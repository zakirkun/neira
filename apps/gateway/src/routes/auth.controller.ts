import { Body, Controller, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public, RateLimit } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller('auth')
export class AuthGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @Public()
  @RateLimit({ limit: 5, windowSec: 60 })
  @Post('otp/request')
  requestOtp(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/otp/request',
      method: 'POST',
      body,
      timeoutMs: 12000,
    });
  }

  @Public()
  @RateLimit({ limit: 15, windowSec: 60 })
  @Post('otp/verify')
  verifyOtp(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/otp/verify',
      method: 'POST',
      body,
    });
  }

  @Public()
  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('google')
  googleLogin(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/google',
      method: 'POST',
      body,
      timeoutMs: 10000,
    });
  }

  @Public()
  @RateLimit({ limit: 15, windowSec: 60 })
  @Post('register')
  register(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/register',
      method: 'POST',
      body,
    });
  }

  @Public()
  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('login')
  login(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/login',
      method: 'POST',
      body,
    });
  }

  @Public()
  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('refresh')
  refresh(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/refresh',
      method: 'POST',
      body,
    });
  }

  @Post('logout')
  logout(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/logout',
      method: 'POST',
      body,
    });
  }
}
