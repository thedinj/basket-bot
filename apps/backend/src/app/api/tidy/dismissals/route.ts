import { dismissTidySuggestionRequestSchema, ValidationError } from "@basket-bot/core";
import { AuthenticatedRequest, withAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import * as tidyService from "@/lib/services/tidyService";
import { NextResponse } from "next/server";

/** POST /api/tidy/dismissals — never raise this suggestion again (for this user). */
async function handlePost(req: AuthenticatedRequest) {
    try {
        const parsed = dismissTidySuggestionRequestSchema.safeParse(await req.json());
        if (!parsed.success) {
            throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid dismissal");
        }
        tidyService.dismiss(req.auth.sub, parsed.data.key);
        return NextResponse.json({ ok: true });
    } catch (error) {
        return toErrorResponse(error, req, { userId: req.auth.sub });
    }
}

/** DELETE /api/tidy/dismissals — bring every dismissed suggestion back. */
async function handleDelete(req: AuthenticatedRequest) {
    try {
        const restored = tidyService.restoreDismissed(req.auth.sub);
        return NextResponse.json({ restored });
    } catch (error) {
        return toErrorResponse(error, req, { userId: req.auth.sub });
    }
}

export const POST = withAuth(handlePost);
export const DELETE = withAuth(handleDelete);
