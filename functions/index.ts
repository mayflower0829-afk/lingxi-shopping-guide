// index.ts — deployed Sites Function entry (Deno). Platform supplies ./_qoder/*;
// do NOT include _qoder/ in the Function ZIP. QODER_PAT / QODER_DATABASE are
// platform-injected Tenant Secrets read only inside the Function.
import { createDatabaseClient, createSiteContext, errorResponse } from './_qoder/backend.mjs';
import { application } from './app.mjs';

const handle = application({ db: createDatabaseClient() });
Deno.serve(async request => {
  let context;
  try {
    context = createSiteContext(request);
    return await handle(context);
  } catch (error) {
    return errorResponse(error, context?.requestId);
  }
});