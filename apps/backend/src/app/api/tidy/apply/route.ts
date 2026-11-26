import { applyTidyFixRequestSchema, ValidationError } from "@basket-bot/core";
import { AuthenticatedRequest, withAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import * as tidyService from "@/lib/services/tidyService";
import { NextResponse } from "next/server";

/**
 * POST /api/tidy/apply
 * Accept one Diagnostics suggestion, as proposed or as the user edited it: merge items, rename
 * an item, or set a recipe ingredient's shopping name. Merges and renames remember the old
 * name (StoreItemAlias) so it keeps resolving to the survivor.
 */
async function handlePost(req: AuthenticatedRequest) {
    try {
        const parsed = applyTidyFixRequestSchema.safeParse(await req.json());
        if (!parsed.success) {
            throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid fix");
        }
        tidyService.applyFix(parsed.data, req.auth.sub);
        return NextResponse.json({ ok: true });
    } catch (error) {
        return toErrorResponse(error, req, { userId: req.auth.sub });
    }
}

export const POST = withAuth(handlePost);
