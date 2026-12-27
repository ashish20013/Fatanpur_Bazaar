import { z } from 'zod';
import { CARE_TYPES, LAB_KINDS, PARTNER_ROLES } from '@fb/shared-types';

/**
 * A partner application. `requestedRole` is what the customer ASKS for — it is stored in
 * partner_applications.requested_role and never written to users.role here. Only an admin's
 * approval changes a role (PartnersService.approve). There is no `role` and no `userId` field:
 * the applicant is always the signed-in user, taken from the token.
 */
const coord = z.number().finite();
/**
 * v2 P7c (A41) — a shop's KYC. Only what a payout and a pickup need, and Aadhaar's last 4 digits only (never the
 * number). The bank account is encrypted the moment it arrives; the pin is decided by the server (§11.3/§11.4).
 */
export const ShopKycSchema = z
  .object({
    address: z.string().trim().min(5).max(300),
    gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/).optional(),
    fssai: z.string().trim().regex(/^\d{14}$/).optional(),
    aadhaarLast4: z.string().trim().regex(/^\d{4}$/).optional(),
    pin: z.object({ lat: coord, lng: coord, deviceFixId: z.number().int().positive().nullable().optional() }).strict(),
    bank: z
      .object({
        holder: z.string().trim().min(2).max(100),
        account: z.string().trim().regex(/^\d{9,18}$/),
        ifsc: z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/),
      })
      .strict(),
  })
  .strict();
export type ShopKyc = z.infer<typeof ShopKycSchema>;

/**
 * v2 P9d-1 (C157) — what a doctor gives at the door: council registration (checked by a person with doctors.verify
 * against the NMC / State Medical Council register), degree, speciality and his own fee (owner: "fees registration
 * ke time dalna hoga"). The upper limit of the fee is a panel setting, checked in the service.
 */
export const DoctorApplySchema = z
  .object({
    regNo: z.string().trim().toUpperCase().regex(/^[A-Z0-9/.\- ]{3,40}$/),
    council: z.string().trim().min(3).max(80),
    qualification: z.string().trim().min(2).max(120),
    /** v2 P14f — departments (the first is his main one); the older app sends the words instead */
    deptIds: z.array(z.number().int().positive()).min(1).max(5).optional(),
    speciality: z.string().trim().min(2).max(80).optional(),
    experienceYears: z.number().int().min(0).max(70).optional(),
    fee: z.number().int().min(0).max(20000),
  })
  .strict()
  .refine((d) => Boolean(d.deptIds || d.speciality), { path: ['deptIds'] });
export type DoctorApply = z.infer<typeof DoctorApplySchema>;

/** v2 P14g (C203) — a medical store also gives its drug licence and its pharmacist; both are checked against the papers. */
export const MedApplySchema = z
  .object({
    licenceNo: z.string().trim().toUpperCase().min(5).max(60),
    licenceTill: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    pharmacist: z.string().trim().min(3).max(100),
    pharmacistReg: z.string().trim().toUpperCase().min(3).max(40),
  })
  .strict();

/** v2 P14h, P14i (C211, C217) — a test centre or a hospital: its registration, the doctor in charge and what it will do. */
export const CareApplySchema = z
  .object({
    kind: z.enum([...LAB_KINDS, 'HOSPITAL']),
    regNo: z.string().trim().toUpperCase().min(4).max(60),
    regTill: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    doctor: z.string().trim().min(3).max(100),
    doctorReg: z.string().trim().toUpperCase().min(3).max(40),
    types: z.array(z.enum(CARE_TYPES)).min(1).max(12),
    /** a hospital: the departments it runs */
    deptIds: z.array(z.number().int().positive()).max(30).optional(),
  })
  .strict();

export const ApplySchema = z
  .object({
    requestedRole: z.enum(PARTNER_ROLES as unknown as [string, ...string[]]),
    fullName: z.string().trim().min(2).max(100),
    businessName: z.string().trim().max(120).optional(),
    villageText: z.string().trim().min(2).max(120),
    about: z.string().trim().max(1000).optional(),
    shop: ShopKycSchema.optional(),
    /** v2 P9b — the category page the shop applied from ("इस श्रेणी में दुकान जोड़ें"); the reviewer sees it. */
    categorySlug: z.string().trim().regex(/^[a-z0-9-]{2,80}$/).optional(),
    doctor: DoctorApplySchema.optional(),
    med: MedApplySchema.optional(),
    care: CareApplySchema.optional(),
  })
  // A shop cannot be paid or picked up from without these — asked once, at the door.
  .refine((d) => d.requestedRole !== 'SELLER' || Boolean(d.shop), { path: ['shop'] })
  .refine((d) => d.requestedRole !== 'DOCTOR' || Boolean(d.doctor), { path: ['doctor'] });
export type ApplyDto = z.infer<typeof ApplySchema>;

export const ListQuerySchema = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const DecisionSchema = z.object({
  note: z.string().trim().max(255).optional(),
  /** SELLER only: link the applicant to this existing shop (one without a login) instead of making a new one. */
  sellerId: z.number().int().positive().optional(),
});
export const OwnerSchema = z.object({ phone: z.string().trim().min(10).max(15) }).strict();
export const RejectSchema = z.object({ note: z.string().trim().min(3).max(255) });
