import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Public, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { notFound } from '../../common/errors';
import { SettingsService } from '../settings/settings.service';
import { ContentService } from './content.service';
import { TestimonialsService } from './testimonials.service';
import { TextOverridesService, type PublicOverrides, type TextRow } from './text-overrides.service';
import { forbidden } from '../../common/errors';
import { isGlobalAdmin } from '../../common/types';

const Contact = z.object({ name: z.string().trim().min(1).max(120), phone: z.string().trim().regex(/^[6-9]\d{9}$/), subject: z.string().max(180).optional(), message: z.string().trim().min(5).max(2000), orderNumber: z.string().regex(/^FB-\d{8}-\d{4,6}$/).optional() });
const Page = z.object({ title: z.string().min(2).max(180), bodyHtml: z.string().max(200000), seoTitle: z.string().max(180).optional(), seoDescription: z.string().max(320).optional(), isPublished: z.boolean().optional() });
const Post_ = z.object({ title: z.string().min(3).max(220), excerpt: z.string().max(400).optional(), bodyHtml: z.string().max(400000), coverUrl: z.string().max(255).optional(), status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']), seoTitle: z.string().max(180).optional(), seoDescription: z.string().max(320).optional(), categoryId: z.number().int().positive().nullable().optional() });
const Testi = z.object({
  name: z.string().trim().min(1).max(80),
  village: z.string().trim().max(80).nullable().optional(),
  textHi: z.string().trim().min(5).max(400),
  textEn: z.string().trim().max(400).nullable().optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(-999).max(999).optional(),
});
const Faq = z.object({ question: z.string().min(3).max(300), answer: z.string().min(2).max(5000), pageScope: z.string().max(60).optional(), sortOrder: z.number().int().optional(), isActive: z.boolean().optional() });

@Controller('content')
@Public()
export class ContentController {
  constructor(
    private readonly content: ContentService,
    private readonly testimonials: TestimonialsService,
    private readonly cfg: SettingsService,
    private readonly texts: TextOverridesService,
  ) {}
  /** P3d — customers' words above the footer (empty when the owner switched them off). */
  @Get('testimonials')
  testimonialList(): Promise<unknown> {
    return this.testimonials.publicList();
  }

  /** A32 — the owner's text overrides (web + app merge them over their own shabdkosh). */
  @Get('i18n')
  i18n(): Promise<PublicOverrides> {
    return this.texts.publicList();
  }

  /** v2 P2.2 — while the owner keeps the blog OFF it does not exist: 404, not an empty list. */
  private async blogOn(): Promise<void> {
    if (!(await this.cfg.feature('blog'))) throw notFound();
  }
  @Get('pages/:slug')
  page(@Param('slug') slug: string): Promise<unknown> {
    return this.content.page(slug);
  }
  @Get('faqs')
  faqs(@Query('scope') scope?: string): Promise<unknown> {
    return this.content.faqs(scope?.slice(0, 60) || 'home');
  }
  @Get('blog')
  async blog(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    await this.blogOn();
    const { page, perPage } = pageArgs(q, 12, 50);
    const r = await this.content.blogList(page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }
  @Get('blog/:slug')
  async post(@Param('slug') slug: string): Promise<unknown> {
    await this.blogOn();
    return this.content.blogPost(slug);
  }
  /**
   * Public settings (is_public=1 only) — website ka header/footer, delivery fee, store hours,
   * support number sab yahin se aate hain. ⚠️ Secret settings (upi_vpa, keys) is list me nahi aatin.
   */
  @Get('settings')
  settings(): Promise<Record<string, string | null>> {
    return this.content.publicSettings();
  }

  @Get('sitemap')
  async sitemap(): Promise<unknown> {
    const s = await this.content.sitemap();
    return (await this.cfg.feature('blog')) ? s : { ...s, blog: [] };
  }
  @Post('contact')
  @RateLimit({ bucket: 'contact', by: 'ip', limit: 3, windowSec: 3600 })
  contact(@Body(new ZodPipe(Contact)) b: z.infer<typeof Contact>, @Req() req: AppRequest): Promise<unknown> {
    return this.content.contact(b, clientIp(req));
  }
}

@Controller('admin/content')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('content.manage')
export class AdminContentController {
  constructor(
    private readonly content: ContentService,
    private readonly testimonials: TestimonialsService,
  ) {}
  /** P3d — testimonials: list, add, edit, on/off (archive), order. No hard delete from the panel. */
  @Get('testimonials')
  testimonialAdmin(): Promise<unknown> {
    return this.testimonials.adminList();
  }
  @Post('testimonials')
  testimonialAdd(@Body(new ZodPipe(Testi)) b: z.infer<typeof Testi>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.testimonials.save(null, b, u, clientIp(req));
  }
  @Patch('testimonials/:id')
  testimonialEdit(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Testi.partial())) b: Partial<z.infer<typeof Testi>>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.testimonials.save(id, b, u, clientIp(req));
  }
  @Get('pages')
  pages(): Promise<unknown> {
    return this.content.adminPages();
  }
  @Put('pages/:slug')
  async savePage(@Param('slug') slug: string, @Body(new ZodPipe(Page)) b: z.infer<typeof Page>): Promise<{ ok: true }> {
    await this.content.savePage(slug.slice(0, 120), b);
    return { ok: true };
  }
  @Get('pages/:slug')
  page(@Param('slug') slug: string): Promise<unknown> {
    return this.content.adminPage(slug.slice(0, 120));
  }
  @Get('posts')
  posts(): Promise<unknown> {
    return this.content.adminPosts();
  }
  @Get('posts/:id')
  post(@Param('id', ParseIntPipe) id: number): Promise<unknown> {
    return this.content.adminPost(id);
  }
  @Delete('posts/:id')
  async removePost(@Param('id', ParseIntPipe) id: number): Promise<{ ok: true }> {
    await this.content.removePost(id);
    return { ok: true };
  }
  @Get('faqs')
  faqs(): Promise<unknown> {
    return this.content.adminFaqs();
  }
  @Delete('faqs/:id')
  async removeFaq(@Param('id', ParseIntPipe) id: number): Promise<{ ok: true }> {
    await this.content.removeFaq(id);
    return { ok: true };
  }
  @Post('posts')
  create(@Body(new ZodPipe(Post_)) b: z.infer<typeof Post_>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.content.savePost(null, u.id, b);
  }
  @Put('posts/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Post_)) b: z.infer<typeof Post_>, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.content.savePost(id, u.id, b);
  }
  @Post('faqs')
  faq(@Body(new ZodPipe(Faq)) b: z.infer<typeof Faq>): Promise<unknown> {
    return this.content.saveFaq(null, b);
  }
  @Put('faqs/:id')
  faqUpdate(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(Faq)) b: z.infer<typeof Faq>): Promise<unknown> {
    return this.content.saveFaq(id, b);
  }
  @Get('messages')
  messages(): Promise<unknown> {
    return this.content.messages();
  }
  @Patch('messages/:id')
  @HttpCode(200)
  async message(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ status: z.enum(['NEW', 'IN_PROGRESS', 'RESOLVED']), note: z.string().max(500).optional() }))) b: { status: 'NEW' | 'IN_PROGRESS' | 'RESOLVED'; note?: string }, @CurrentUser() u: AuthUser): Promise<{ ok: true }> {
    await this.content.setMessageStatus(id, b.status, b.note, u.id);
    return { ok: true };
  }
}

// ── A32 / C32: text overrides — GLOBAL admin only ──────────────────────────────
const TextKey = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)+$/).max(120);
const TextLangZ = z.enum(['hi', 'en']);
/** Plain text: markup and control characters are refused, not cleaned, so nothing surprising is saved. */
const TextBody = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((v) => !/[<>]/.test(v), { message: 'plain text only (no < or >)' })
    // eslint-disable-next-line no-control-regex -- refusing control characters is the point
    .refine((v) => !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v), { message: 'no control characters' }),
});

@Controller('admin/texts')
@Roles('ADMIN')
export class AdminTextsController {
  constructor(private readonly texts: TextOverridesService) {}

  private only(u: AuthUser): void {
    if (!isGlobalAdmin(u)) throw forbidden();
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>): Promise<PagedResult<TextRow>> {
    this.only(u);
    const { page, perPage } = pageArgs(q, 50, 100);
    const r = await this.texts.adminList(String(q.q ?? '').slice(0, 80), page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }

  @Put(':key/:lang')
  @RateLimit({ bucket: 'text_override', by: 'user', limit: 120, windowSec: 3600 })
  async set(
    @CurrentUser() u: AuthUser,
    @Param('key', new ZodPipe(TextKey)) key: string,
    @Param('lang', new ZodPipe(TextLangZ)) lang: 'hi' | 'en',
    @Body(new ZodPipe(TextBody)) b: z.infer<typeof TextBody>,
    @Req() req: AppRequest,
  ): Promise<{ ok: true }> {
    this.only(u);
    await this.texts.set(key, lang, b.text, { id: u.id, role: u.role }, clientIp(req));
    return { ok: true };
  }

  @Delete(':key/:lang')
  @RateLimit({ bucket: 'text_override', by: 'user', limit: 120, windowSec: 3600 })
  async reset(
    @CurrentUser() u: AuthUser,
    @Param('key', new ZodPipe(TextKey)) key: string,
    @Param('lang', new ZodPipe(TextLangZ)) lang: 'hi' | 'en',
    @Req() req: AppRequest,
  ): Promise<{ ok: true }> {
    this.only(u);
    await this.texts.reset(key, lang, { id: u.id, role: u.role }, clientIp(req));
    return { ok: true };
  }
}
