import { placeItemsInAisleRequestSchema, ValidationError } from "@basket-bot/core";
import { AuthenticatedRequest, withAuth } from "@/lib/auth/withAuth";
import { toErrorResponse } from "@/lib/errors/handleRouteError";
import * as storeEntityService from "@/lib/services/storeEntityService";
import { NextResponse } from "next/server";

/**
 * PUT /api/stores/{storeId}/aisles/{aisleId}/placements
 * Re-files many items within one aisle in one write ("Sort into sections"): each to one of the
 * aisle's sections, or to the aisle with no section.
 */
async function handlePut(
    req: AuthenticatedRequest,
    { params }: { params: Promise<Record<string, string>> }
) {
    try {
        const { storeId, aisleId } = await params;
        const parsed = placeItemsInAisleRequestSchema.safeParse(await req.json());
        if (!parsed.success) {
            throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid placements");
        }

        const result = storeEntityService.placeItemsInAisle({
            storeId,
            aisleId,
            placements: parsed.data.placements,
            userId: req.auth.sub,
        });
        return NextResponse.json(result);
    } catch (error) {
        return toErrorResponse(error, req, { userId: req.auth.sub });
    }
}

export const PUT = withAuth(handlePut);
