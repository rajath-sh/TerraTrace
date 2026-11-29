# TerraTrace AWS deployment

Deploy the existing IEEE ClimateChain app to one invitation-only AWS environment. API Gateway serves HTTPS and invokes Next.js on Lambda. Cognito handles sign-in, and a private S3 bucket stores existing plans, drafts and evidence. For the two large campus reference datasets, Lambda verifies the session and issues a short-lived URL to a separate private S3 bucket. The browser continues to run the current climate models, Web Workers and 3D scenes.

## Deploy

Use PowerShell 7, AWS CLI v2 with an authenticated deployment identity, and Docker with Linux amd64 build support. Docker builds the release before the script creates AWS resources. The default is `terratrace-dev` in Mumbai. Use the region where you can use these services on your AWS account. The deployment uses billable AWS services subject to your account plan and credits.

```powershell
aws sts get-caller-identity
./cloud/deploy.ps1 -Region ap-south-1
```

Use `-Profile terratrace-new` for the reviewed Mumbai release. The script creates or reuses the ECR repository, pushes an image, and creates a change set using the private reviewed v2 template and the `terratrace-dev-cfn-execution` service role. The change set may remove the former CloudFront resources. The script rejects removal or replacement of other resources, stages both campus datasets without overwriting existing objects, and checks HTTPS health and anonymous access to campus datasets and workspaces. It prints the application URL and user pool ID. Use `-ImageUri` to deploy an already-pushed Linux amd64 release image from the approved repository when the build ran elsewhere.

## Invite users

Create one Cognito group per institution with a name such as `tenant-campus-a`. In the returned user pool, create each user with their email address and assign exactly one `tenant-*` group before they first sign in. Cognito uses the configured email delivery for the invitation. Workspace records are private to the signed-in member within their institution. To test isolation, invite users in two groups, save a record as the first user, reload to verify persistence, and sign in as the second user to verify the record is absent. Test save and reload on the Campus Resilience page with the full frozen source bundle.

To use an existing local plan or receipt in the hosted app, export it from the existing origin and use the same import controls at the AWS URL. Browser data stays tied to the origin where it was created. Review usage in AWS Billing and keep the versioned workspace bucket and user pool when replacing a deployment.
