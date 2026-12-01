import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../common/auth/auth-user.interface';
import { CurrentUser } from '../common/auth/current-user.decorator';
import { JwtAuthGuard } from '../common/auth/jwt-auth.guard';
import { Roles } from '../common/auth/roles.decorator';
import { RolesGuard } from '../common/auth/roles.guard';
import { ConfirmExchangeDto } from './dto/confirm-exchange.dto';
import { RespondExchangeDto } from './dto/respond-exchange.dto';
import { ExchangesService } from './exchanges.service';

@Controller('exchanges')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('pharmacy')
export class ExchangesController {
  constructor(private readonly exchangesService: ExchangesService) {}

  @Get('incoming')
  incoming(@CurrentUser() user: AuthUser) {
    return this.exchangesService.incoming(user);
  }

  @Get('outgoing')
  outgoing(@CurrentUser() user: AuthUser) {
    return this.exchangesService.outgoing(user);
  }

  @Get('available')
  listAvailable(@CurrentUser() user: AuthUser) {
    return this.exchangesService.listAvailable(user);
  }

  @Post(':id/request')
  requestExchange(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.exchangesService.requestExchange(user, id);
  }

  @Patch(':id/accept')
  acceptRequest(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RespondExchangeDto,
  ) {
    return this.exchangesService.acceptRequest(user, id, dto.action);
  }

  @Patch(':id/confirm')
  confirm(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ConfirmExchangeDto,
  ) {
    return this.exchangesService.confirm(user, id, dto.action);
  }

  @Patch(':id/respond')
  respond(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: RespondExchangeDto,
  ) {
    return this.exchangesService.respond(user, id, dto.action);
  }

  @Patch(':id/complete')
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.exchangesService.complete(user, id);
  }
}
