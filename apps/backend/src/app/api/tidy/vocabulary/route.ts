import { AuthenticatedRequest, withAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import * as tidyService from "@/lib/services/tidyService";
import { NextResponse } from "next/server";

/**
 * GET /api/tidy/vocabulary
 * What the user's stores already call things, most used first, one spelling per item. Recipe
 * import and the shopping-name field map onto these so a recipe's "Lemons" becomes "Lemon".
 */
async function handleGet(req: AuthenticatedRequest) {
    try {
        return NextResponse.json({ vocabulary: tidyService.getVocabulary(req.auth.sub) });
    } catch (error) {
        return toErrorResponse(error, req, { userId: req.auth.sub });
    }
}

export const GET = withAuth(handleGet);
