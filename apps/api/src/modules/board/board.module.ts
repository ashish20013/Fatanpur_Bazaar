import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseIntPipe, Patch, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { BOARD_KINDS, BOARD_PARTS, BOARD_TOPICS, boardKindOf, JOB_STAGES, type BoardKind, type BoardPost, type BoardRights, type BoardStatus } from '@fb/shared-types';
import { z } from 'zod';
import { CurrentUser, MaybeUser, OptionalAuth, RateLimit, RequirePermission, Roles } from '../../common/decorators';
import { AppError, notFound } from '../../common/errors';
import { PagedResult } from '../../common/interceptors/transform.interceptor';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { clientIp, pageArgs, type AppRequest, type AuthUser } from '../../common/types';
import { CatalogModule } from '../catalog/catalog.module';
import { BOARD_PAPERS, KycDocumentsService } from '../partners/kyc-documents.service';
import { PartnersModule } from '../partners/partners.module';
import { CREATE, EDIT, PosterInput, type BoardInput } from './board.schemas';
import { BoardService } from './board.service';

const Reason = z.object({ reason: z.string().trim().min(3).max(300).optional() }).strict();
const kindOf = (path: string): BoardKind => {
  const k = boardKindOf(path);
  if (!k) throw notFound();
  return k;
};
const read = (schema: z.ZodType<BoardInput>, raw: unknown): BoardInput => new ZodPipe(schema).transform(raw) as BoardInput;
const pick = <T extends string>(list: readonly T[], v: string | undefined): T | undefined => list.find((x) => x === v);

/** C273 — `:kind` is the word in the address of the category: khad, yojana, naukri, vakil, zameen. */
@Controller('board')
export class BoardController {
  constructor(private readonly board: BoardService) {}

  @Get('rights')
  rights(@CurrentUser() u: AuthUser): Promise<BoardRights> {
    return this.board.rights(u);
  }
  @Get('mine')
  mine(@CurrentUser() u: AuthUser): Promise<BoardPost[]> {
    return this.board.mine(u);
  }
  @Post('poster')
  @RateLimit({ bucket: 'board_poster', by: 'user', limit: 5, windowSec: 86400 })
  register(@Body(new ZodPipe(PosterInput)) b: z.infer<typeof PosterInput>, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<unknown> {
    return this.board.register(b, u, clientIp(req));
  }

  @Get('posts/:id')
  @OptionalAuth()
  one(@Param('id', ParseIntPipe) id: number, @MaybeUser() u: AuthUser | undefined): Promise<BoardPost> {
    return this.board.one(id, u);
  }
  @Patch('posts/:id')
  @RateLimit({ bucket: 'board_edit', by: 'user', limit: 60, windowSec: 3600 })
  async edit(@Param('id', ParseIntPipe) id: number, @Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<BoardPost> {
    const { kind, mine } = await this.board.one(id, u);
    if (!mine && !this.board.manages(u)) throw notFound();
    return this.board.edit(id, read(EDIT[kind], raw), u, clientIp(req));
  }
  @Delete('posts/:id')
  async remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    await this.board.remove(id, u, clientIp(req));
    return { ok: true };
  }
  @Post('posts/:id/photo')
  @RateLimit({ bucket: 'board_photo', by: 'user', limit: 20, windowSec: 3600 })
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  photo(@Param('id', ParseIntPipe) id: number, @UploadedFile() photo: Express.Multer.File | undefined, @CurrentUser() u: AuthUser): Promise<BoardPost> {
    if (!photo) throw new AppError('VALIDATION_FAILED', {}, { field: 'photo' });
    return this.board.setPhoto(id, photo.buffer, u);
  }
  @Delete('posts/:id/photo')
  removePhoto(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<BoardPost> {
    return this.board.removePhoto(id, u);
  }
  @Post('posts/:id/report')
  @HttpCode(200)
  @RateLimit({ bucket: 'board_report', by: 'user', limit: 20, windowSec: 86400 })
  report(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    return this.board.report(id, u);
  }
  @Post('posts/:id/vote')
  @HttpCode(200)
  @RateLimit({ bucket: 'board_vote', by: 'user', limit: 60, windowSec: 3600 })
  vote(@Param('id', ParseIntPipe) id: number, @Body(new ZodPipe(z.object({ stillThere: z.boolean() }).strict())) b: { stillThere: boolean }, @CurrentUser() u: AuthUser): Promise<BoardPost> {
    return this.board.vote(id, b.stillThere, u);
  }

  @Get(':kind')
  @OptionalAuth()
  async list(@Param('kind') path: string, @Query() q: Record<string, string>, @MaybeUser() u: AuthUser | undefined): Promise<PagedResult<BoardPost>> {
    const kind = kindOf(path);
    const { page, perPage } = pageArgs(q, 24, 48);
    const f = {
      part: pick<string>(BOARD_PARTS[kind], q.part),
      topic: pick<string>(BOARD_TOPICS[kind], q.topic),
      stage: kind === 'JOB' ? pick(JOB_STAGES, q.stage) : undefined,
      villageId: /^\d{1,9}$/.test(q.villageId ?? '') ? Number(q.villageId) : undefined,
      q: q.q?.trim().slice(0, 60) || undefined,
    };
    const r = await this.board.list(kind, f, page, perPage, u);
    return new PagedResult(r.items, page, perPage, r.total);
  }
  @Post(':kind')
  @RateLimit({ bucket: 'board_create', by: 'user', limit: 40, windowSec: 86400 })
  create(@Param('kind') path: string, @Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<BoardPost> {
    const kind = kindOf(path);
    return this.board.create(kind, read(CREATE[kind], raw), u, clientIp(req));
  }
}

@Controller('admin/board')
@Roles('ADMIN', 'SUPERVISOR')
@RequirePermission('board.manage')
export class AdminBoardController {
  constructor(
    private readonly board: BoardService,
    private readonly docs: KycDocumentsService,
  ) {}

  @Get()
  async list(@Query() q: Record<string, string>, @CurrentUser() u: AuthUser): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 30, 100);
    const status = pick<BoardStatus>(['PENDING', 'LIVE', 'REJECTED'], q.status) ?? 'PENDING';
    const r = await this.board.adminList({ status, kind: pick(BOARD_KINDS, q.kind) }, page, perPage, u);
    return new PagedResult(r.items, page, perPage, r.total);
  }
  @Get('posters')
  async posters(@Query() q: Record<string, string>): Promise<PagedResult<unknown>> {
    const { page, perPage } = pageArgs(q, 30, 100);
    const r = await this.board.posters(pick(['PENDING', 'APPROVED', 'REJECTED', 'STOPPED'], q.status) ?? 'PENDING', page, perPage);
    return new PagedResult(r.items, page, perPage, r.total);
  }
  @Get('papers/:userId')
  async papers(@Param('userId', ParseIntPipe) userId: number, @CurrentUser() u: AuthUser): Promise<unknown> {
    if (!(await this.docs.onBoard(userId))) throw notFound(); // this permission is not a key to every partner's papers
    return this.docs.list({ userId, kinds: BOARD_PAPERS }, u);
  }
  @Post('papers/:userId/:id/review')
  @HttpCode(200)
  async reviewPaper(
    @Param('userId', ParseIntPipe) userId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body(new ZodPipe(z.object({ status: z.enum(['ACCEPTED', 'REJECTED']), note: z.string().trim().max(255).optional() }).strict())) b: { status: 'ACCEPTED' | 'REJECTED'; note?: string },
    @CurrentUser() u: AuthUser,
    @Req() req: AppRequest,
  ): Promise<{ ok: true }> {
    if (!(await this.docs.onBoard(userId)) || !(await this.docs.list({ id, userId, kinds: BOARD_PAPERS }, u)).length) throw notFound();
    await this.docs.review(id, b.status, b.note, u, clientIp(req));
    return { ok: true };
  }
  @Post('posters/:id/:action')
  @HttpCode(200)
  async poster(@Param('id', ParseIntPipe) id: number, @Param('action') action: string, @Body(new ZodPipe(Reason)) b: { reason?: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    const what = pick(['approve', 'reject', 'stop'], action);
    if (!what) throw notFound();
    await this.board.decidePoster(id, what, b.reason, u, clientIp(req));
    return { ok: true };
  }
  @Post(':id/:action')
  @HttpCode(200)
  async decide(@Param('id', ParseIntPipe) id: number, @Param('action') action: string, @Body(new ZodPipe(Reason)) b: { reason?: string }, @CurrentUser() u: AuthUser, @Req() req: AppRequest): Promise<{ ok: true }> {
    if (action !== 'approve' && action !== 'reject') throw notFound();
    await this.board.decide(id, action === 'approve', b.reason, u, clientIp(req));
    return { ok: true };
  }
}

@Module({ imports: [CatalogModule, PartnersModule], controllers: [BoardController, AdminBoardController], providers: [BoardService] })
export class BoardModule {}
