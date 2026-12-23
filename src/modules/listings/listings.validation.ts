import { z } from 'zod';

export const listingTypeSchema = z.enum(['sale', 'rent', 'land', 'commercial']);

const furnishingSchema = z.enum(['unfurnished', 'semi-furnished', 'furnished']);

const moneySchema = z.coerce.number().int().nonnegative().max(10_000_000_000);

const booleanQuery = z.preprocess((value) => {
  if (typeof value === 'string') {
    return value.toLowerCase() === 'true';
  }
  return value;
}, z.boolean());

const amenityIdsQuery = z.preprocess((value) => {
  if (typeof value === 'string') {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => String(item).split(',')).map((item) => item.trim()).filter(Boolean);
  }
  return value;
}, z.array(z.uuid()).max(50).optional());

export const createListingSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(20).max(5000),
  listingType: listingTypeSchema,
  priceKobo: moneySchema,
  priceNegotiable: z.boolean().optional(),
  categoryId: z.uuid().optional(),
  stateId: z.uuid().optional(),
  lgaId: z.uuid().optional(),
  addressLine: z.string().trim().max(255).optional(),
  landmark: z.string().trim().max(255).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  bedrooms: z.coerce.number().int().min(0).max(50).optional(),
  bathrooms: z.coerce.number().int().min(0).max(50).optional(),
  toilets: z.coerce.number().int().min(0).max(50).optional(),
  sizeSqm: z.coerce.number().nonnegative().max(1_000_000).optional(),
  furnishing: furnishingSchema.optional(),
  titleDocument: z.string().trim().max(60).optional(),
  neighborhood: z.string().trim().max(160).optional(),
  serviceChargeKobo: moneySchema.optional(),
  agencyFeeKobo: moneySchema.optional(),
  cautionFeeKobo: moneySchema.optional(),
  availableFrom: z.coerce.date().optional(),
  amenityIds: z.array(z.uuid()).max(50).optional(),
});

export const updateListingSchema = createListingSchema.partial();

export const listingsQuerySchema = z.object({
  q: z.string().trim().max(160).optional(),
  listingType: listingTypeSchema.optional(),
  category: z.string().trim().max(120).optional(),
  categoryId: z.uuid().optional(),
  stateId: z.uuid().optional(),
  lgaId: z.uuid().optional(),
  minPrice: moneySchema.optional(),
  maxPrice: moneySchema.optional(),
  minPriceKobo: moneySchema.optional(),
  maxPriceKobo: moneySchema.optional(),
  beds: z.coerce.number().int().min(0).max(50).optional(),
  baths: z.coerce.number().int().min(0).max(50).optional(),
  bedrooms: z.coerce.number().int().min(0).max(50).optional(),
  bathrooms: z.coerce.number().int().min(0).max(50).optional(),
  furnishing: furnishingSchema.optional(),
  titleDocument: z.string().trim().max(60).optional(),
  amenityIds: amenityIdsQuery,
  verifiedOnly: booleanQuery.optional(),
  isFeatured: booleanQuery.optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'popular', 'relevance']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const mapQuerySchema = listingsQuerySchema.extend({
  north: z.coerce.number().min(-90).max(90),
  south: z.coerce.number().min(-90).max(90),
  east: z.coerce.number().min(-180).max(180),
  west: z.coerce.number().min(-180).max(180),
  zoom: z.coerce.number().min(1).max(22).optional(),
});

export const updateLocationSchema = z.object({
  stateId: z.uuid().optional(),
  lgaId: z.uuid().optional(),
  neighborhood: z.string().trim().max(160).optional(),
  addressLine: z.string().trim().max(255).optional(),
  landmark: z.string().trim().max(255).optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
});

export const coverPhotoSchema = z.object({ photoId: z.uuid() });

export const listingStatusSchema = z.object({
  status: z.enum(['active', 'inactive', 'sold', 'let']),
});

export const reportListingSchema = z.object({
  reason: z.string().trim().min(3).max(120),
  note: z.string().trim().max(1000).optional(),
});

export const userListingsQuerySchema = z.object({
  status: z.enum(['active', 'sold', 'draft']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const myListingsQuerySchema = z.object({
  status: z.enum([
    'DRAFT',
    'PENDING_REVIEW',
    'PUBLISHED',
    'REJECTED',
    'EXPIRED',
    'ARCHIVED',
    'SOLD',
    'RENTED',
    'DELISTED',
  ]).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const listingIdParamsSchema = z.object({ id: z.uuid() });

export const listingRefParamsSchema = z.object({ id: z.string().trim().min(1).max(220) });

export const photoIdParamsSchema = z.object({ id: z.uuid(), photoId: z.uuid() });

export const reorderPhotosSchema = z.object({ photoIds: z.array(z.uuid()).min(1).max(20) });

export type CreateListingInput = z.infer<typeof createListingSchema>;
export type UpdateListingInput = z.infer<typeof updateListingSchema>;
export type ListingsQuery = z.infer<typeof listingsQuerySchema>;
export type MapQuery = z.infer<typeof mapQuerySchema>;
export type MyListingsQuery = z.infer<typeof myListingsQuerySchema>;
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;
export type ListingStatusInput = z.infer<typeof listingStatusSchema>;
export type ReportListingInput = z.infer<typeof reportListingSchema>;
export type UserListingsQuery = z.infer<typeof userListingsQuerySchema>;
