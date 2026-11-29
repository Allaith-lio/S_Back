import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/auth/jwt-auth.guard';
import { Roles } from '../common/auth/roles.decorator';
import { RolesGuard } from '../common/auth/roles.guard';
import { CreateAdminInventoryDto } from './dto/create-admin-inventory.dto';
import { UpdatePharmacyDto } from './dto/update-pharmacy.dto';
import { AdminService } from './admin.service';
import { UpdateInventoryDto } from '../inventory/dto/update-inventory.dto';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('pharmacies')
  listPharmacies() {
    return this.adminService.listPharmacies();
  }

  @Patch('pharmacies/:id')
  updatePharmacy(
    @Param('id') id: string,
    @Body() dto: UpdatePharmacyDto,
  ) {
    return this.adminService.updatePharmacy(id, dto);
  }

  @Delete('pharmacies/:id')
  deactivatePharmacy(@Param('id') id: string) {
    return this.adminService.deactivatePharmacy(id);
  }

  @Get('inventory')
  listInventory(@Query('pharmacy_id') pharmacyId?: string) {
    return this.adminService.listInventory(pharmacyId);
  }

  @Post('inventory')
  createInventory(@Body() dto: CreateAdminInventoryDto) {
    return this.adminService.createInventory(dto);
  }

  @Patch('inventory/:id')
  updateInventory(@Param('id') id: string, @Body() dto: UpdateInventoryDto) {
    return this.adminService.updateInventory(id, dto);
  }

  @Delete('inventory/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteInventory(@Param('id') id: string) {
    return this.adminService.deleteInventory(id);
  }

  @Get('exchanges')
  listExchanges() {
    return this.adminService.listExchanges();
  }

  @Get('stats')
  getStats() {
    return this.adminService.getStats();
  }
}
