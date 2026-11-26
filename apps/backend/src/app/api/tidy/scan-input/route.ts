import { AuthenticatedRequest, withAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import * as tidyService from "@/lib/services/tidyService";
import { NextResponse } from "next/server";

/**
 * GET /api/tidy/scan-input
 * Every item (with its location, the dedupe blocking key) and every live recipe ingredient,
 * in one response, for the client-side AI scan. The backend makes no LLM calls.
 */
async function handleGet(req: AuthenticatedRequest) {
    try {
        return NextResponse.json({ input: tidyService.getScanInput(req.auth.sub) });
    } catch (error) {
        return toErrorResponse(error, req, { userId: req.auth.sub });
    }
}

export const GET = withAuth(handleGet);
