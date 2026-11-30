import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/auth/jwt-auth.guard';
import { Roles } from '../common/auth/roles.decorator';
import { RolesGuard } from '../common/auth/roles.guard';
import { UpdatePharmacyDto } from './dto/update-pharmacy.dto';
import { AdminService } from './admin.service';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('medicines')
  listMedicines() {
    return this.adminService.listMedicines();
  }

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

  @Get('exchanges')
  listExchanges() {
    return this.adminService.listExchanges();
  }

  @Get('stats')
  getStats() {
    return this.adminService.getStats();
  }
}
