import { z } from 'zod';
import { PARTNER_ROLES } from '@fb/shared-types';

/**
 * A partner application. `requestedRole` is what the customer ASKS for — it is stored in
 * partner_applications.requested_role and never written to users.role here. Only an admin's
 * approval changes a role (PartnersService.approve). There is no `role` and no `userId` field:
 * the applicant is always the signed-in user, taken from the token.
 */
export const ApplySchema = z.object({
  requestedRole: z.enum(PARTNER_ROLES as unknown as [string, ...string[]]),
  fullName: z.string().trim().min(2).max(100),
  businessName: z.string().trim().max(120).optional(),
  villageText: z.string().trim().min(2).max(120),
  about: z.string().trim().max(1000).optional(),
});
export type ApplyDto = z.infer<typeof ApplySchema>;

export const ListQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const DecisionSchema = z.object({ note: z.string().trim().max(255).optional() });
export const RejectSchema = z.object({ note: z.string().trim().min(3).max(255) });
