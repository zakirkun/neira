import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { ApiResponse, ClientBootTokenResponseDto } from '@neira/contracts';
import { Public, RateLimit } from '../auth/auth.decorators';
import { ClientBootTokenGuard } from '../auth/client-boot-token.guard';
import { DeviceTokenService } from '../auth/device-token.service';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller('auth')
export class AuthGatewayController {
  constructor(
    private readonly downstream: DownstreamClientService,
    private readonly deviceTokens: DeviceTokenService,
  ) {}

  @Public()
  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('client-token')
  @HttpCode(200)
  async issueClientToken(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<ClientBootTokenResponseDto>> {
    const rawUa = req.headers['user-agent'];
    const userAgent = Array.isArray(rawUa) ? rawUa[0] : rawUa;
    const rawForwarded = req.headers['x-forwarded-for'];
    const forwardedIp = Array.isArray(rawForwarded)
      ? rawForwarded[0]
      : rawForwarded?.split(',')[0]?.trim();
    const ipAddress = forwardedIp || req.ip || 'unknown';

    const data = await this.deviceTokens.issueDeviceToken(body, {
      userAgent,
      ipAddress,
    });

    return {
      success: true,
      data,
      meta: {
        requestId: req.correlationId ?? 'unknown',
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Public()
  @UseGuards(ClientBootTokenGuard)
  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('client-token/revoke')
  @HttpCode(200)
  async revokeClientToken(
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<{ revoked: boolean; tokenId?: string }>> {
    const deviceId = req.deviceAttestation?.deviceId;
    const data = deviceId
      ? await this.deviceTokens.revokeDeviceToken(deviceId)
      : { revoked: false };

    return {
      success: true,
      data,
      meta: {
        requestId: req.correlationId ?? 'unknown',
        timestamp: new Date().toISOString(),
      },
    };
  }

  @Public()
  @UseGuards(ClientBootTokenGuard)
  @RateLimit({ limit: 25, windowSec: 60 })
  @Post('captcha/challenge')
  createCaptcha(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/captcha/challenge',
      method: 'POST',
      body,
    });
  }

  @Public()
  @UseGuards(ClientBootTokenGuard)
  @RateLimit({ limit: 25, windowSec: 60 })
  @Post('captcha/verify')
  verifyCaptcha(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/captcha/verify',
      method: 'POST',
      body,
    });
  }

  @Public()
  @UseGuards(ClientBootTokenGuard)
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
  @UseGuards(ClientBootTokenGuard)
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
  @UseGuards(ClientBootTokenGuard)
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
  @UseGuards(ClientBootTokenGuard)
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
  @UseGuards(ClientBootTokenGuard)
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
  @UseGuards(ClientBootTokenGuard)
  @RateLimit({ limit: 5, windowSec: 60 })
  @Post('forgot-password/request')
  requestPasswordReset(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/forgot-password/request',
      method: 'POST',
      body,
      timeoutMs: 12000,
    });
  }

  @Public()
  @UseGuards(ClientBootTokenGuard)
  @RateLimit({ limit: 10, windowSec: 60 })
  @Post('forgot-password/reset')
  resetPassword(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/forgot-password/reset',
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

  // --- 2FA & Passkey Security Endpoints ---

  @Get('security/status')
  getSecurityStatus(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/security/status',
      method: 'GET',
    });
  }

  @Post('2fa/setup')
  setupTotp(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/2fa/setup',
      method: 'POST',
    });
  }

  @Post('2fa/enable')
  enableTotp(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/2fa/enable',
      method: 'POST',
      body,
    });
  }

  @Post('2fa/disable')
  disableTotp(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/2fa/disable',
      method: 'POST',
      body,
    });
  }

  @Public()
  @UseGuards(ClientBootTokenGuard)
  @RateLimit({ limit: 15, windowSec: 60 })
  @Post('2fa/verify-login')
  verifyTwoFactorLogin(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/2fa/verify-login',
      method: 'POST',
      body,
    });
  }

  @Post('passkeys/register/options')
  createPasskeyRegisterOptions(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/passkeys/register/options',
      method: 'POST',
    });
  }

  @Post('passkeys/register/verify')
  verifyPasskeyRegister(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/passkeys/register/verify',
      method: 'POST',
      body,
    });
  }

  @Public()
  @UseGuards(ClientBootTokenGuard)
  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('passkeys/login/options')
  createPasskeyLoginOptions(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/passkeys/login/options',
      method: 'POST',
      body,
    });
  }

  @Public()
  @UseGuards(ClientBootTokenGuard)
  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('passkeys/login/verify')
  verifyPasskeyLogin(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/auth/passkeys/login/verify',
      method: 'POST',
      body,
    });
  }

  @Delete('passkeys/:id')
  deletePasskey(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/auth/passkeys/${encodeURIComponent(id)}`,
      method: 'DELETE',
    });
  }
}
