declare module "../../cursor/identity.js" {
  export type IdentityOk = {
    verified: true;
    sub: string;
    kind?: string;
    stage?: string;
    appVisibility?: string;
    userId?: number;
    ownerUserId?: number;
    ownerTeamId?: number;
    teamRole?: string;
    name?: string;
    email?: string;
    simulated?: boolean;
  };

  export function getIdentity(
    request: Request,
  ): Promise<IdentityOk | { verified: false; reason: string }>;

  export function requireIdentity(
    request: Request,
    options?: { onFailure?: "throw" },
  ): Promise<IdentityOk | Response>;

  export function requireTeamRole(
    identity: IdentityOk,
    roles: string[],
    options?: { onFailure?: "throw" },
  ): IdentityOk | Response;
}
