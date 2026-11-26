import { AuthenticatedRequest, withAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import * as tidyService from "@/lib/services/tidyService";
import { NextResponse } from "next/server";

/** DELETE /api/tidy/aliases/{aliasId} — forget a remembered name. */
async function handleDelete(
    req: AuthenticatedRequest,
    { params }: { params: Promise<Record<string, string>> }
) {
    try {
        const { aliasId } = await params;
        tidyService.deleteAlias(aliasId, req.auth.sub);
        return NextResponse.json({ ok: true });
    } catch (error) {
        return toErrorResponse(error, req, { userId: req.auth.sub });
    }
}

export const DELETE = withAuth(handleDelete);
