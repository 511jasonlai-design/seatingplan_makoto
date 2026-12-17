declare module "../../cursor/identity.js" {
  export type IdentityOk = {
    verified: true;
    sub: string;
    kind?: string;
    stage?: string;
    name?: string;
    email?: string;
    simulated?: boolean;
  };

  export function requireIdentity(
    request: Request,
    options?: { onFailure?: "throw" },
  ): Promise<IdentityOk | Response>;
}
