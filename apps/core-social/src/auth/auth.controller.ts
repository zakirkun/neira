import { Body, Controller, Headers, HttpCode, Ip, Post, Req } from '@nestjs/common';
import type {
  ApiResponse,
  AuthResponseDto,
  GoogleAuthResponseDto,
  RequestOtpResponseDto,
  VerifyOtpResponseDto,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { parseWithSchema, requestOtpSchema, verifyOtpSchema } from './auth.validation';

@Controller('internal/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly otpService: OtpService,
  ) {}

  @Post('otp/request')
  @HttpCode(200)
  async requestOtp(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<RequestOtpResponseDto>> {
    const dto = parseWithSchema(requestOtpSchema, body);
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
  ): Promise<ApiResponse<AuthResponseDto>> {
    const data = await this.authService.login(body, ip);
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

  private ok<T>(data: T, req: RequestWithCorrelation): ApiResponse<T> {
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
