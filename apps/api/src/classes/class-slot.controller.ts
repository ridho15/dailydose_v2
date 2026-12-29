import {
  HttpCode,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard, type AuthenticatedRequest } from '../identity/auth.guard';
import { ClassSlotService, type ClassSlotCancellationReason } from './slot-kelas.service';

@Controller('class-slots')
@UseGuards(AuthGuard)
export class ClassSlotController {
  constructor(private readonly slots: ClassSlotService) {}

  @Get()
  list(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('until') until?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('includeHistorical') includeHistorical?: string,
    @Query('mine') mine?: string,
  ) {
    return this.slots.list(req.principal, {
      branchId,
      status,
      from,
      until,
      cursor,
      limit: limit ? Number(limit) : undefined,
      includeHistorical: includeHistorical === 'true',
      mine: mine === 'true',
    });
  }

  @Get('riwayat')
  riwayat(
    @Req() req: AuthenticatedRequest,
    @Query('branchId') branchId?: string,
    @Query('from') from?: string,
    @Query('until') until?: string,
    @Query('status') status?: string,
    @Query('tanpaPresensi') tanpaPresensi?: string,
    @Query('limit') limit?: string,
  ) {
    return this.slots.riwayat(req.principal, {
      branchId,
      from,
      until,
      status,
      tanpaPresensi: tanpaPresensi === 'true',
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post()
  create(
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key: string,
    @Body()
    body: {
      branchId: string;
      classTypeId: string;
      studioId: string;
      roomId?: string;
      instructorUserId?: string;
      startAt: string;
      endAt: string;
      capacity?: number;
      bookingCutoffHours?: number | null;
    },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      res,
      this.slots.create(req.principal, body, key, req.correlationId ?? 'unknown'),
    );
  }

  @Post(':id/assign-instructor')
  assign(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Headers('idempotency-key') key: string,
    @Body() body: { instructorUserId: string; expectedVersion?: number },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      res,
      this.slots.assign(req.principal, id, body, key, req.correlationId ?? 'unknown'),
    );
  }

  @Patch(':id')
  update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Headers('idempotency-key') key: string,
    @Body()
    body: {
      classTypeId: string;
      studioId?: string;
      roomId?: string | null;
      instructorUserId?: string | null;
      startAt: string;
      endAt: string;
      capacity?: number;
      bookingCutoffHours?: number | null;
      expectedVersion?: number;
      reason: string;
    },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      res,
      this.slots.update(req.principal, id, body, key, req.correlationId ?? 'unknown'),
    );
  }

  @Post(':id/publish')
  publish(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Headers('idempotency-key') key: string,
    @Body() body: { expectedVersion: number },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      res,
      this.slots.publish(req.principal, id, body, key, req.correlationId ?? 'unknown'),
    );
  }

  @Post(':id/cancel')
  cancel(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Headers('idempotency-key') key: string,
    @Body()
    body: {
      reasonCode: ClassSlotCancellationReason;
      expectedVersion: number;
      note?: string;
      notifyParticipants?: boolean;
      overridePaidPayroll?: boolean;
    },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      res,
      this.slots.cancel(req.principal, id, body, key, req.correlationId ?? 'unknown'),
    );
  }

  /** Manager/Owner cabang atau Super Owner: setujui (`approve`) atau tolak (`reject`) pengajuan pembatalan kelas. */
  @Post('cancellation-requests/:requestId/:decision')
  @HttpCode(200)
  putuskanPengajuanBatal(
    @Req() req: AuthenticatedRequest,
    @Param('requestId') requestId: string,
    @Param('decision') decision: string,
    @Body() body: { note?: string },
  ) {
    return this.slots.putuskanPengajuanBatal(req.principal, requestId, decision, body ?? {}, req.correlationId ?? 'unknown');
  }

  /** Super Owner: selesaikan kelas yang sudah lewat sejak tanggal tertentu (penyelesaian mundur). */
  @Post('selesaikan-lampau')
  @HttpCode(200)
  selesaikanLampau(
    @Req() req: AuthenticatedRequest,
    @Body() body: { sejak?: string; branchId?: string },
  ) {
    return this.slots.selesaikanLampau(req.principal, body ?? {});
  }

  @Post(':id/complete')
  complete(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Headers('idempotency-key') key: string,
    @Body() body: { expectedVersion?: number; controlHash?: string; reason?: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      res,
      this.slots.complete(req.principal, id, body, key, req.correlationId ?? 'unknown'),
    );
  }

  @Get(':id/completion-control')
  completionControl(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.slots.completionControl(req.principal, id);
  }

  private async respond(res: Response, promise: ReturnType<ClassSlotService['create']>) {
    const result = await promise;
    res.status(result.status);
    res.setHeader('Idempotency-Replayed', String(result.replay));
    return { ...(result.body as object), idempotentReplay: result.replay };
  }
}
