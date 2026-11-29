import { IsIn } from 'class-validator';

export class RespondExchangeDto {
  @IsIn(['accept', 'reject'])
  action: 'accept' | 'reject';
}
