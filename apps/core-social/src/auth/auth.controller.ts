import { Body, Controller, Headers, HttpCode, Ip, Post, Req } from '@nestjs/common';
import type { ApiResponse, AuthResponseDto } from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { AuthService } from './auth.service';

@Controller('internal/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(
    @Body() body: unknown,
    @Ip() ip: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AuthResponseDto>> {
    const data = await this.authService.register(body, ip);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Ip() ip: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AuthResponseDto>> {
    const data = await this.authService.login(body, ip);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AuthResponseDto>> {
    const data = await this.authService.refresh(body);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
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
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
