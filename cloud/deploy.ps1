[CmdletBinding()]
param(
    [ValidatePattern('^[a-z][a-z0-9-]{1,26}$')]
    [string]$Stack = 'terratrace-dev',
    [string]$Region = 'ap-south-1',
    [string]$Profile,
    [string]$ImageUri
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$env:AWS_PAGER = ''
$awsCli = (Get-Command aws -ErrorAction SilentlyContinue).Source
if (!$awsCli) {
    $awsCli = @("$env:LOCALAPPDATA/Programs/Amazon/AWSCLIV2/aws.exe", "$env:ProgramFiles/Amazon/AWSCLIV2/aws.exe") |
        Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}
if (!$awsCli) { throw 'AWS CLI v2 is unavailable.' }
$iamArguments = @('--region', $Region)
if ($Profile) { $iamArguments += @('--profile', $Profile) }

function Invoke-Aws {
    $result = & $awsCli @iamArguments @args
    if ($LASTEXITCODE -ne 0) { throw "AWS command failed ($LASTEXITCODE): $($args[0]) $($args[1])" }
    return $result
}

$account = Invoke-Aws sts get-caller-identity --query Account --output text
if ($Stack -ne 'terratrace-dev' -or $Region -ne 'ap-south-1' -or $account -ne '163742164222') {
    throw 'The reviewed release is scoped to terratrace-dev in the approved Mumbai account.'
}
$templateUrl = 'https://terratrace-cfn-review-163742164222-ap-south-1.s3.ap-south-1.amazonaws.com/releases/terratrace-dev-v3.yaml'
$executionRole = "arn:aws:iam::${account}:role/terratrace-dev-cfn-execution"

$existing = & $awsCli @iamArguments cloudformation describe-stacks --stack-name $Stack --query 'Stacks[0].StackStatus' --output text 2>&1
$type = 'UPDATE'
if ($LASTEXITCODE -ne 0) {
    if (($existing | Out-String) -notmatch 'ValidationError.*does not exist') { throw ($existing | Out-String) }
    $type = 'CREATE'
} elseif ($existing -eq 'ROLLBACK_COMPLETE') {
    throw 'The failed stack must be removed by the account owner before this name can be reused.'
} elseif ($existing -eq 'REVIEW_IN_PROGRESS') {
    $type = 'CREATE'
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $repository = "$Stack-app"
    $registry = "$account.dkr.ecr.$Region.amazonaws.com"
    $domainPrefix = "$Stack-$account-$Region"
    $tag = [DateTime]::UtcNow.ToString('yyyyMMddHHmmss') + '-' + [guid]::NewGuid().ToString('n').Substring(0, 8)
    $image = "${registry}/${repository}:$tag"

    if ($ImageUri) {
        if ($ImageUri -notmatch ('^' + [regex]::Escape("${registry}/${repository}:") + '[0-9]{14}-[a-f0-9]{8}$')) {
            throw 'The prebuilt image must be a versioned image in the approved TerraTrace ECR repository.'
        }
        $image = $ImageUri
    } else {
    Get-Command docker -ErrorAction Stop | Out-Null
    # Build before creating any AWS resources.
    & docker buildx build --platform linux/amd64 --provenance=false --sbom=false --load --tag $image .
    if ($LASTEXITCODE -ne 0) { throw 'Application image build failed.' }

    $check = & $awsCli @iamArguments ecr describe-repositories --repository-names $repository 2>&1
    if ($LASTEXITCODE -ne 0) {
        if (($check | Out-String) -notmatch 'RepositoryNotFoundException') { throw ($check | Out-String) }
        Invoke-Aws ecr create-repository --repository-name $repository --image-tag-mutability IMMUTABLE | Out-Null
    }

    Invoke-Aws ecr get-login-password | & docker login --username AWS --password-stdin $registry
    if ($LASTEXITCODE -ne 0) { throw 'ECR login failed.' }
    & docker push $image
    if ($LASTEXITCODE -ne 0) { throw 'ECR push failed.' }
    }

    $changeSet = "terratrace-dev-release-$tag"
    $failureMode = @()
    if ($type -eq 'CREATE') { $failureMode = @('--on-stack-failure', 'DO_NOTHING') }
    Invoke-Aws cloudformation create-change-set --stack-name $Stack --change-set-name $changeSet `
        --change-set-type $type --template-url $templateUrl --role-arn $executionRole `
        --capabilities CAPABILITY_NAMED_IAM --parameters "ParameterKey=ImageUri,ParameterValue=$image" `
        "ParameterKey=DomainPrefix,ParameterValue=$domainPrefix" "ParameterKey=ReservedConcurrency,ParameterValue=0" @failureMode | Out-Null
    $wait = & $awsCli @iamArguments cloudformation wait change-set-create-complete --stack-name $Stack --change-set-name $changeSet 2>&1
    $status = $LASTEXITCODE
    $review = (Invoke-Aws cloudformation describe-change-set --stack-name $Stack --change-set-name $changeSet --output json) -join "`n" | ConvertFrom-Json
    if ($status -ne 0) { throw "Change set could not be prepared: $($review.StatusReason) $wait" }
    foreach ($change in $review.Changes) {
        $resource = $change.ResourceChange
        if ($resource.Action -eq 'Remove' -and $resource.LogicalResourceId -in @('AssetsDistribution','AssetsAccess','AssetsPolicy')) {
            continue
        }
        if ($resource.Action -eq 'Remove' -or $resource.Replacement -in @('True','Conditional')) {
            throw "Deployment would remove or replace $($resource.LogicalResourceId)."
        }
    }
    $executeOptions = @()
    if ($existing -in @('CREATE_FAILED','UPDATE_FAILED')) { $executeOptions = @('--disable-rollback') }
    Invoke-Aws cloudformation execute-change-set --stack-name $Stack --change-set-name $changeSet @executeOptions
    Invoke-Aws cloudformation wait "stack-$($type.ToLowerInvariant())-complete" --stack-name $Stack

    $outputs = @{}
    $deployed = Invoke-Aws cloudformation describe-stacks --stack-name $Stack --query 'Stacks[0].Outputs' --output json
    foreach ($item in (ConvertFrom-Json -InputObject ($deployed -join "`n"))) { $outputs[$item.OutputKey] = $item.OutputValue }
    foreach ($file in @('campus/study.json','campus/osm-raw.json')) {
        $upload = & $awsCli @iamArguments s3api put-object --bucket $outputs.AssetsBucket --key $file `
            --body "./public/$file" --content-type application/json --if-none-match '*' --expected-bucket-owner $account 2>&1
        if ($LASTEXITCODE -ne 0 -and ($upload | Out-String) -notmatch 'PreconditionFailed') {
            throw ($upload | Out-String)
        }
    }

    $health = Invoke-RestMethod "$($outputs.AppUrl)/api/health"
    if ($health.status -ne 'ok') { throw 'AWS application health check failed.' }
    $asset = curl.exe --silent --show-error --output NUL --write-out '%{http_code} %{redirect_url}' "$($outputs.AppUrl)/campus/study.json"
    if ($LASTEXITCODE -ne 0 -or $asset -notlike "307 https://$($outputs.AssetsBucket).s3.$Region.amazonaws.com/campus/study.json?*") {
        throw 'The public campus dataset did not redirect to the expected private S3 object.'
    }
    $gate = Invoke-WebRequest "$($outputs.AppUrl)/api/workspace?key=receipts" -SkipHttpErrorCheck
    if ($gate.StatusCode -ne 401) { throw 'Unauthenticated workspace access smoke check failed.' }
    [pscustomobject]@{ AppUrl = $outputs.AppUrl; UserPoolId = $outputs.UserPoolId; Health = $health.status }
}
finally {
    Pop-Location
}
