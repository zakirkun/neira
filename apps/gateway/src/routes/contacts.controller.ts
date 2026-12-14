import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RateLimit } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller('contacts')
export class ContactsGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @RateLimit({ limit: 10, windowSec: 60 })
  @Post('match')
  matchContacts(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/contacts/match',
      method: 'POST',
      body,
      timeoutMs: 8000,
    });
  }
}
