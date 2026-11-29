export const workspaceHeader = "X-TerraTrace-Workspace";
export const institutionMode = "institution";

export function isInstitutionWorkspace(search: string) {
  return new URLSearchParams(search).get("mode") === institutionMode;
}
