import { Body, Controller, HttpCode, Module, Post } from '@nestjs/common';
import { z } from 'zod';
import { OptionalAuth, Public, RateLimit } from '../../common/decorators';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { MAX_CHARS } from '../../domain/list-parser';
import { ShoppingService } from './shopping.service';

const ParseSchema = z.object({ text: z.string().trim().min(2).max(MAX_CHARS) }).strict();

/** v2 P11b — open to everyone, like the search box: reading a list changes nothing. */
@Controller('shopping')
@Public()
@OptionalAuth()
export class ShoppingController {
  constructor(private readonly svc: ShoppingService) {}

  @Post('parse')
  @HttpCode(200)
  @RateLimit({ bucket: 'list_parse', by: 'user', limit: 40, windowSec: 600 })
  parse(@Body(new ZodPipe(ParseSchema)) b: { text: string }): Promise<unknown> {
    return this.svc.parse(b.text);
  }
}

@Module({ controllers: [ShoppingController], providers: [ShoppingService], exports: [ShoppingService] })
export class ShoppingModule {}
