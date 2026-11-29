import type { AuthUser } from '@dhiyora/types';

/** Authentication context attached to a request by the SessionGuard. */
export interface AuthContext {
  user: AuthUser;
  sessionId: string;
}

/** Client details recorded on a new session. */
export interface RequestContext {
  ipAddress: string | null;
  userAgent: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Express declares Request in this global namespace
  namespace Express {
    interface Request {
      /** Set by the SessionGuard on authenticated routes. */
      auth?: AuthContext;
    }
  }
}
