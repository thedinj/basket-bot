import { AuthenticatedRequest, withAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import * as tidyService from "@/lib/services/tidyService";
import { NextResponse } from "next/server";

/**
 * GET /api/tidy
 * The Diagnostics report: rule-based name suggestions across every store and recipe the user
 * can see (dismissals already filtered out), the remembered names, and the dismissed keys so
 * the client can filter its own AI suggestions the same way.
 */
async function handleGet(req: AuthenticatedRequest) {
    try {
        return NextResponse.json({ report: tidyService.getReport(req.auth.sub) });
    } catch (error) {
        return toErrorResponse(error, req, { userId: req.auth.sub });
    }
}

export const GET = withAuth(handleGet);
