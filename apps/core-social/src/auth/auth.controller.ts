import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Ip,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  ApiResponse,
  AuthResponseDto,
  CaptchaChallengeResponseDto,
  CaptchaVerifyResponseDto,
  ClientBootTokenResponseDto,
  ForgotPasswordRequestResponseDto,
  GoogleAuthResponseDto,
  PasskeyLoginOptionsResponseDto,
  PasskeyRegisterOptionsResponseDto,
  PasskeySummaryDto,
  RequestOtpResponseDto,
  SecurityStatusDto,
  TotpEnableResponseDto,
  TotpSetupResponseDto,
  TwoFactorChallengeDto,
  VerifyOtpResponseDto,
} from '@neira/contracts';
import { signClientBootToken, type RequestWithCorrelation } from '@neira/common';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { CaptchaService } from './captcha.service';
import { SecurityService } from './security.service';
import {
  captchaChallengeSchema,
  captchaVerifySchema,
  clientBootTokenSchema,
  parseWithSchema,
  requestOtpSchema,
  verifyOtpSchema,
} from './auth.validation';

@Controller('internal/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly otpService: OtpService,
    private readonly captchaService: CaptchaService,
    private readonly securityService: SecurityService,
  ) {}

  @Post('client-token')
  @HttpCode(200)
  issueClientBootToken(
    @Body() body: unknown,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): ApiResponse<ClientBootTokenResponseDto> {
    const dto = parseWithSchema(clientBootTokenSchema, body);
    const signed = signClientBootToken({
      deviceId: dto.deviceId,
      platform: dto.platform,
      appVersion: dto.appVersion,
      userAgent,
    });
    return this.ok(
      {
        clientToken: signed.token,
        expiresInSec: signed.expiresInSec,
        issuedAt: signed.issuedAt,
      },
      req,
    );
  }

  @Post('captcha/challenge')
  @HttpCode(200)
  async createCaptchaChallenge(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<CaptchaChallengeResponseDto>> {
    const dto = parseWithSchema(captchaChallengeSchema, body ?? {});
    const data = await this.captchaService.createChallenge(dto.purpose);
    return this.ok(data, req);
  }

  @Post('captcha/verify')
  @HttpCode(200)
  async verifyCaptcha(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<CaptchaVerifyResponseDto>> {
    const dto = parseWithSchema(captchaVerifySchema, body);
    const data = await this.captchaService.verifyChallenge(dto.challengeId, dto.answer);
    return this.ok(data, req);
  }

  @Post('otp/request')
  @HttpCode(200)
  async requestOtp(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<RequestOtpResponseDto>> {
    const dto = parseWithSchema(requestOtpSchema, body);
    if (dto.purpose === 'REGISTER') {
      await this.captchaService.assertValid('REGISTER', dto);
    }
    const data = await this.otpService.requestOtp(dto.phone, dto.purpose);
    return this.ok(data, req);
  }

  @Post('otp/verify')
  @HttpCode(200)
  async verifyOtp(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<VerifyOtpResponseDto>> {
    const dto = parseWithSchema(verifyOtpSchema, body);
    const data = await this.otpService.verifyOtp(dto.phone, dto.code, dto.purpose);
    return this.ok(data, req);
  }

  @Post('register')
  async register(
    @Body() body: unknown,
    @Ip() ip: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AuthResponseDto>> {
    const data = await this.authService.register(body, ip);
    return this.ok(data, req);
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Ip() ip: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AuthResponseDto | TwoFactorChallengeDto>> {
    const data = await this.authService.login(body, ip);
    return this.ok(data, req);
  }

  @Post('forgot-password/request')
  @HttpCode(200)
  async requestPasswordReset(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<ForgotPasswordRequestResponseDto>> {
    const data = await this.authService.requestPasswordReset(body);
    return this.ok(data, req);
  }

  @Post('forgot-password/reset')
  @HttpCode(200)
  async resetPassword(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ reset: true }>> {
    const data = await this.authService.resetPassword(body);
    return this.ok(data, req);
  }

  @Post('google')
  @HttpCode(200)
  async loginWithGoogle(
    @Body() body: unknown,
    @Ip() ip: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<GoogleAuthResponseDto>> {
    const data = await this.authService.loginWithGoogle(body, ip);
    return this.ok(data, req);
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AuthResponseDto>> {
    const data = await this.authService.refresh(body);
    return this.ok(data, req);
  }

  @Post('logout')
  @HttpCode(200)
  async logout(
    @Body() body: unknown,
    @Headers('authorization') authHeader: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ loggedOut: true }>> {
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const data = await this.authService.logout(body, bearer);
    return this.ok(data, req);
  }

  // =========================================================================
  // Security Settings: 2FA (TOTP + Backup Codes) & Passkeys (WebAuthn ES256)
  // =========================================================================

  @Get('security/status')
  async getSecurityStatus(
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<SecurityStatusDto>> {
    const uid = this.requireUserId(userId);
    const data = await this.securityService.getStatus(uid);
    return this.ok(data, req);
  }

  @Post('2fa/setup')
  @HttpCode(200)
  async setupTotp(
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<TotpSetupResponseDto>> {
    const uid = this.requireUserId(userId);
    const data = await this.securityService.setupTotp(uid);
    return this.ok(data, req);
  }

  @Post('2fa/enable')
  @HttpCode(200)
  async enableTotp(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<TotpEnableResponseDto>> {
    const uid = this.requireUserId(userId);
    const data = await this.securityService.enableTotp(uid, body);
    return this.ok(data, req);
  }

  @Post('2fa/disable')
  @HttpCode(200)
  async disableTotp(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ disabled: true }>> {
    const uid = this.requireUserId(userId);
    const data = await this.securityService.disableTotp(uid, body);
    return this.ok(data, req);
  }

  @Post('2fa/verify-login')
  @HttpCode(200)
  async verifyTwoFactorLogin(
    @Body() body: unknown,
    @Ip() ip: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AuthResponseDto>> {
    const data = await this.authService.verifyTwoFactorLogin(body, ip);
    return this.ok(data, req);
  }

  @Post('passkeys/register/options')
  @HttpCode(200)
  async createPasskeyRegisterOptions(
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<PasskeyRegisterOptionsResponseDto>> {
    const uid = this.requireUserId(userId);
    const data = await this.securityService.createPasskeyRegisterOptions(uid);
    return this.ok(data, req);
  }

  @Post('passkeys/register/verify')
  @HttpCode(200)
  async verifyPasskeyRegister(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<PasskeySummaryDto>> {
    const uid = this.requireUserId(userId);
    const data = await this.securityService.verifyPasskeyRegister(uid, body);
    return this.ok(data, req);
  }

  @Post('passkeys/login/options')
  @HttpCode(200)
  async createPasskeyLoginOptions(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<PasskeyLoginOptionsResponseDto>> {
    const data = await this.securityService.createPasskeyLoginOptions(body);
    return this.ok(data, req);
  }

  @Post('passkeys/login/verify')
  @HttpCode(200)
  async verifyPasskeyLogin(
    @Body() body: unknown,
    @Ip() ip: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AuthResponseDto>> {
    const data = await this.authService.verifyPasskeyLogin(body, ip);
    return this.ok(data, req);
  }

  @Delete('passkeys/:id')
  async deletePasskey(
    @Headers('x-user-id') userId: string | undefined,
    @Param('id') id: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ deleted: true; id: string }>> {
    const uid = this.requireUserId(userId);
    const data = await this.securityService.deletePasskey(uid, id);
    return this.ok(data, req);
  }

  private requireUserId(userId: string | undefined): string {
    if (!userId) {
      throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    }
    return userId;
  }

  private ok<T>(data: T, req: RequestWithCorrelation): ApiResponse<T> {
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
