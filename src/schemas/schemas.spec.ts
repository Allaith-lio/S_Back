import { ExchangeRequestSchema } from './exchange-request.schema';
import { InventorySchema } from './inventory.schema';
import { MedicineSchema } from './medication.schema';
import { NotificationSchema } from './notification.schema';
import { PharmacySchema } from './pharmacy.schema';
import { UserSchema } from './user.schema';

describe('API persistence schemas', () => {
  it('keeps passwords out of normal user queries and makes email unique', () => {
    expect(UserSchema.path('passwordHash').options.select).toBe(false);
    expect(UserSchema.path('email').options.unique).toBe(true);
  });

  it('indexes pharmacy locations for geospatial queries', () => {
    expect(PharmacySchema.indexes()).toContainEqual([
      { location: '2dsphere' },
      {},
    ]);
  });

  it('keeps inventory batches unique by pharmacy, medicine, and expiry', () => {
    expect(InventorySchema.indexes()).toContainEqual([
      { pharmacyId: 1, medicineId: 1, expiryDate: 1 },
      { unique: true },
    ]);
  });

  it('uses a sparse unique key to prevent duplicate open alerts', () => {
    expect(ExchangeRequestSchema.path('openAlertKey').options).toMatchObject({
      unique: true,
      sparse: true,
    });
  });

  it('defines the medication and notification fields used by the API', () => {
    expect(MedicineSchema.path('scientificName')).toBeDefined();
    expect(MedicineSchema.path('form')).toBeDefined();
    expect(MedicineSchema.path('strength')).toBeDefined();
    expect(MedicineSchema.path('manufacturer')).toBeDefined();
    expect(NotificationSchema.path('relatedExchangeId')).toBeDefined();
    expect(NotificationSchema.path('isRead').defaultValue).toBe(false);
  });
});
