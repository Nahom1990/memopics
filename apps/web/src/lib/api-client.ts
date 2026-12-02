import { createApiClient } from "@photobook/api-client";

import { publicEnv } from "@/env.public";

/** Browser client: uses the public API URL and includes auth/guest cookies. */
export const browserApi = createApiClient({
  baseUrl: publicEnv.NEXT_PUBLIC_API_URL,
  credentials: "include",
});
