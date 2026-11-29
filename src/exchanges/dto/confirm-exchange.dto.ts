import { IsIn } from 'class-validator';

export class ConfirmExchangeDto {
  @IsIn(['confirm', 'dismiss'])
  action: 'confirm' | 'dismiss';
}
