import createClient from "openapi-fetch";

import type { components, operations, paths } from "./schema";

export type { components, operations, paths };

export function createApiClient(baseUrl = "") {
  return createClient<paths>({
    baseUrl,
    credentials: "include",
  });
}

export type WorkspaceApiClient = ReturnType<typeof createApiClient>;
