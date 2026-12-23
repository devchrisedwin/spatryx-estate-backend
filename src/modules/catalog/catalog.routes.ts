import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ListingType } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';

const listingTypeQuery = z.enum(['sale', 'rent', 'land', 'commercial']);

const categoriesQuerySchema = z.object({ listingType: listingTypeQuery.optional() });
const formSchemaQuery = z.object({ listingType: listingTypeQuery });

interface FormField {
  key: string;
  label: string;
  type: string;
  required: boolean;
  step: number;
  options?: string[];
}

function field(key: string, label: string, type: string, required: boolean, step: number, options?: string[]): FormField {
  return { key, label, type, required, step, ...(options ? { options } : {}) };
}

const COMMON_FIELDS: FormField[] = [
  field('title', 'Listing title', 'text', true, 1),
  field('description', 'Description', 'textarea', true, 1),
  field('categoryId', 'Category', 'select', true, 1),
  field('priceKobo', 'Price', 'money', true, 1),
  field('priceNegotiable', 'Price is negotiable', 'boolean', false, 1),
  field('stateId', 'State', 'select', true, 2),
  field('lgaId', 'LGA', 'select', true, 2),
  field('addressLine', 'Street address (private)', 'text', false, 2),
  field('landmark', 'Landmark', 'text', false, 2),
  field('latitude', 'Latitude', 'number', false, 2),
  field('longitude', 'Longitude', 'number', false, 2),
  field('photos', 'Photos (min 5)', 'photos', true, 3),
];

const FORM_SCHEMAS: Record<string, { listingType: string; fields: FormField[] }> = {
  sale: {
    listingType: 'sale',
    fields: [
      ...COMMON_FIELDS,
      field('bedrooms', 'Bedrooms', 'number', true, 1),
      field('bathrooms', 'Bathrooms', 'number', true, 1),
      field('toilets', 'Toilets', 'number', false, 1),
      field('sizeSqm', 'Size (sqm)', 'number', false, 1),
      field('furnishing', 'Furnishing', 'select', false, 1, ['unfurnished', 'semi-furnished', 'furnished']),
      field('titleDocument', 'Title document', 'select', false, 1, [
        'certificate_of_occupancy',
        'governors_consent',
        'deed_of_assignment',
        'survey_plan',
        'excision_gazette',
      ]),
      field('amenityIds', 'Amenities', 'multiselect', false, 1),
    ],
  },
  rent: {
    listingType: 'rent',
    fields: [
      ...COMMON_FIELDS,
      field('bedrooms', 'Bedrooms', 'number', true, 1),
      field('bathrooms', 'Bathrooms', 'number', true, 1),
      field('toilets', 'Toilets', 'number', false, 1),
      field('sizeSqm', 'Size (sqm)', 'number', false, 1),
      field('furnishing', 'Furnishing', 'select', false, 1, ['unfurnished', 'semi-furnished', 'furnished']),
      field('serviceChargeKobo', 'Service charge', 'money', false, 1),
      field('agencyFeeKobo', 'Agency fee', 'money', false, 1),
      field('cautionFeeKobo', 'Caution fee', 'money', false, 1),
      field('availableFrom', 'Available from', 'date', false, 1),
      field('amenityIds', 'Amenities', 'multiselect', false, 1),
    ],
  },
  land: {
    listingType: 'land',
    fields: [
      ...COMMON_FIELDS,
      field('sizeSqm', 'Size (sqm)', 'number', true, 1),
      field('titleDocument', 'Title document', 'select', true, 1, [
        'certificate_of_occupancy',
        'governors_consent',
        'deed_of_assignment',
        'survey_plan',
        'excision_gazette',
      ]),
    ],
  },
  commercial: {
    listingType: 'commercial',
    fields: [
      ...COMMON_FIELDS,
      field('sizeSqm', 'Size (sqm)', 'number', true, 1),
      field('furnishing', 'Furnishing', 'select', false, 1, ['unfurnished', 'semi-furnished', 'furnished']),
      field('amenityIds', 'Amenities', 'multiselect', false, 1),
    ],
  },
};

export const catalogRouter = Router();

catalogRouter.get(
  '/categories',
  validate(categoriesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<{ listingType?: string }>(req, 'query');
    const where: Prisma.CategoryWhereInput = { isActive: true };
    if (query.listingType) {
      where.listingTypes = { has: query.listingType.toUpperCase() as ListingType };
    }
    const categories = await prisma.category.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, slug: true, iconUrl: true, listingTypes: true, parentId: true },
    });
    sendSuccess(res, { message: 'Listing categories retrieved', data: categories });
  }),
);

catalogRouter.get(
  '/amenities',
  asyncHandler(async (_req, res) => {
    const amenities = await prisma.amenity.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true, iconUrl: true },
    });
    sendSuccess(res, { message: 'Amenities retrieved', data: amenities });
  }),
);

catalogRouter.get(
  '/form-schema',
  validate(formSchemaQuery, 'query'),
  asyncHandler(async (req, res) => {
    const { listingType } = getValidated<{ listingType: string }>(req, 'query');
    const schema = FORM_SCHEMAS[listingType];
    sendSuccess(res, { message: 'Listing form schema retrieved', data: schema });
  }),
);
