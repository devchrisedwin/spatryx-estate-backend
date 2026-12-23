import type { Express } from 'express';
import { z } from 'zod';
import type { ZodType } from 'zod';
import { env } from '../config/env.js';
import type { OpenApiAuthMetadata } from '../shared/middleware/auth.js';
import type { DocumentedValidationHandler } from '../shared/middleware/validate.js';

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface OpenApiOperation {
  tags?: string[];
  summary?: string;
  description?: string;
  operationId?: string;
  security?: Array<Record<string, string[]>>;
  parameters?: Array<Record<string, unknown>>;
  requestBody?: Record<string, unknown>;
  responses: Record<string, Record<string, unknown>>;
}

export type OpenApiPathItem = Partial<Record<HttpMethod, OpenApiOperation>>;

interface RouteEntry {
  path: string;
  methods: Record<string, boolean>;
  stack?: RouterLayer[];
}

interface RouterLayer {
  route?: RouteEntry;
  handle?: unknown;
  rawPath?: string;
}

interface RouterLike {
  stack?: RouterLayer[];
}

interface DocumentedMiddleware {
  name?: string;
  __openapiAuth?: OpenApiAuthMetadata;
  __openapiValidation?: DocumentedValidationHandler['__openapiValidation'];
  stack?: RouterLayer[];
}

const paths: Record<string, OpenApiPathItem> = {};
const schemas: Record<string, Record<string, unknown>> = {};

export const TAGS = [
  { name: 'Health', description: 'Service health and readiness probes' },
  { name: 'Auth', description: 'Customer authentication and sessions' },
  { name: 'Admin Auth', description: 'Admin authentication and 2FA' },
  { name: 'Users', description: 'Customer profile and account management' },
  { name: 'Agents', description: 'Agent profiles and verification' },
  { name: 'Listings', description: 'Property listings and discovery' },
  { name: 'Locations', description: 'States, LGAs, categories and amenities' },
  { name: 'Articles', description: 'Editorial content, FAQs and legal pages' },
  { name: 'Chat', description: 'Conversations and messaging' },
  { name: 'Notifications', description: 'Notifications and device tokens' },
  { name: 'Payments', description: 'Payments, webhooks and billing' },
  { name: 'Billing', description: 'Subscriptions, plans and payment methods' },
  { name: 'Services', description: 'Property services marketplace' },
  { name: 'Service Requests', description: 'Service requests, deliverables and escrow' },
  { name: 'Deals', description: 'Buyer-agent deals and commissions' },
  { name: 'Wallet', description: 'Agent wallet, payouts and withdrawals' },
  { name: 'Banks', description: 'Supported banks and payouts' },
  { name: 'Config', description: 'Public application configuration' },
  { name: 'Content', description: 'Help, legal and home content' },
  { name: 'Admin', description: 'Admin back office' },
  { name: 'Monitoring', description: 'Operational incidents and health' },
  { name: 'Webhooks', description: 'External provider webhooks' },
  { name: 'Files', description: 'Uploaded file delivery' },
];

const TAG_BY_PREFIX: Record<string, string> = {
  auth: 'Auth',
  users: 'Users',
  agents: 'Agents',
  listings: 'Listings',
  locations: 'Locations',
  articles: 'Articles',
  help: 'Content',
  legal: 'Content',
  home: 'Content',
  conversations: 'Chat',
  support: 'Chat',
  notifications: 'Notifications',
  payments: 'Payments',
  billing: 'Billing',
  wallet: 'Wallet',
  banks: 'Banks',
  config: 'Config',
  services: 'Services',
  'service-requests': 'Service Requests',
  deals: 'Deals',
  webhooks: 'Webhooks',
  files: 'Files',
  health: 'Health',
};

const ADMIN_TAG_BY_PREFIX: Record<string, string> = {
  auth: 'Admin Auth',
  monitoring: 'Monitoring',
};

const HTTP_METHODS: HttpMethod[] = ['get', 'post', 'put', 'patch', 'delete'];

const successResponseSchema = {
  type: 'object',
  properties: {
    success: { type: 'boolean', example: true },
    message: { type: 'string' },
    data: {},
    meta: { type: 'object', additionalProperties: true },
    requestId: { type: 'string' },
  },
  required: ['success'],
};

const paginationMetaSchema = {
  type: 'object',
  properties: {
    page: { type: 'integer', minimum: 1, example: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 100, example: 20 },
    total: { type: 'integer', minimum: 0, example: 42 },
    totalPages: { type: 'integer', minimum: 0, example: 3 },
    hasNextPage: { type: 'boolean', example: true },
    hasPreviousPage: { type: 'boolean', example: false },
  },
  required: ['page', 'limit', 'total', 'totalPages', 'hasNextPage', 'hasPreviousPage'],
};

const paginatedSuccessResponseSchema = {
  type: 'object',
  properties: {
    success: { type: 'boolean', example: true },
    message: { type: 'string' },
    data: { type: 'array', items: { type: 'object', additionalProperties: true } },
    meta: { $ref: '#/components/schemas/PaginationMeta' },
    requestId: { type: 'string' },
  },
  required: ['success', 'data', 'meta'],
};

const errorResponse = {
  type: 'object',
  properties: {
    success: { type: 'boolean', example: false },
    message: { type: 'string' },
    error: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        details: {},
      },
    },
    requestId: { type: 'string' },
  },
};

export function registerPath(path: string, item: OpenApiPathItem): void {
  paths[path] = { ...(paths[path] ?? {}), ...item };
}

export function registerSchema(name: string, schema: Record<string, unknown>): void {
  schemas[name] = schema;
}

function inlineLocalRefs(value: unknown, definitions: Record<string, unknown>, seen = new Set<string>()): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => inlineLocalRefs(entry, definitions, seen));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }

  const record = value as Record<string, unknown>;
  const reference = record.$ref;
  if (typeof reference === 'string' && reference.startsWith('#/$defs/')) {
    const name = decodeURIComponent(reference.slice('#/$defs/'.length));
    if (seen.has(name)) {
      return { type: 'object', additionalProperties: true };
    }
    const definition = definitions[name];
    if (definition && typeof definition === 'object') {
      return inlineLocalRefs(definition, definitions, new Set([...seen, name]));
    }
  }

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    result[key] = inlineLocalRefs(entry, definitions, seen);
  }
  return result;
}

export function zodSchema(schema: ZodType): Record<string, unknown> {
  try {
    const generated = z.toJSONSchema(schema, {
      target: 'openapi-3.0',
      unrepresentable: 'any',
    }) as Record<string, unknown>;
    const { $schema: _schema, $defs: definitions, ...rest } = generated;
    return inlineLocalRefs(rest, (definitions ?? {}) as Record<string, unknown>) as Record<string, unknown>;
  } catch {
    return { type: 'object', additionalProperties: true };
  }
}

export function standardErrorResponses(): Record<string, Record<string, unknown>> {
  return {
    '400': { description: 'Bad request / validation error', content: { 'application/json': { schema: errorResponse } } },
    '401': { description: 'Authentication required', content: { 'application/json': { schema: errorResponse } } },
    '403': { description: 'Forbidden', content: { 'application/json': { schema: errorResponse } } },
    '404': { description: 'Not found', content: { 'application/json': { schema: errorResponse } } },
    '409': { description: 'Conflict', content: { 'application/json': { schema: errorResponse } } },
    '429': { description: 'Too many requests', content: { 'application/json': { schema: errorResponse } } },
    '500': { description: 'Internal server error', content: { 'application/json': { schema: errorResponse } } },
    '503': {
      description: 'Service temporarily unavailable (for example, a transient database connection failure)',
      content: { 'application/json': { schema: errorResponse } },
    },
  };
}

function asMiddleware(value: unknown): DocumentedMiddleware | null {
  if (!value || (typeof value !== 'function' && typeof value !== 'object')) {
    return null;
  }
  return value as DocumentedMiddleware;
}

function joinPaths(prefix: string, path: string): string {
  if (!path) {
    return prefix || '/';
  }
  if (!prefix || prefix === '/') {
    return `/${path.replace(/^\/+/, '')}`;
  }
  return `${prefix.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`.replace(/\/+/g, '/');
}

function normalizePath(path: string): string {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}').replace(/\/+$/, '') || '/';
}

function humanize(value: string): string {
  return value
    .replace(/[{}]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function pathWords(path: string): string[] {
  return path
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      if (segment.startsWith('{') && segment.endsWith('}')) {
        return `by ${humanize(segment.slice(1, -1))}`;
      }
      return humanize(segment);
    });
}

function operationSummary(method: HttpMethod, path: string): string {
  const words = pathWords(path);
  const prefix = method === 'get' ? 'Get' : method === 'post' ? 'Create / perform' : method === 'put' ? 'Replace' : method === 'patch' ? 'Update' : 'Delete';
  return `${prefix} ${words.join(' ')}`.trim();
}

function operationIdFor(method: HttpMethod, path: string): string {
  const words = path
    .split('/')
    .filter(Boolean)
    .flatMap((segment) => {
      const cleaned = segment.replace(/[{}:]/g, '');
      return humanize(cleaned).split(' ');
    })
    .filter(Boolean);
  return `${method}${words.length > 0 ? words.map((word) => word.replace(/\W/g, '')).join('') : 'Root'}`;
}

function tagsFor(path: string): string[] {
  if (path === '/' || path === '/health' || path.startsWith('/health/')) {
    return ['Health'];
  }
  if (path.startsWith('/admin')) {
    const segment = path.split('/').filter(Boolean)[1] ?? '';
    return [ADMIN_TAG_BY_PREFIX[segment] ?? 'Admin'];
  }
  if (path.startsWith('/webhooks')) {
    return ['Webhooks'];
  }
  const segment = path.split('/').filter(Boolean)[0] ?? '';
  return [TAG_BY_PREFIX[segment] ?? humanize(segment || 'General')];
}

function securityFor(auth?: OpenApiAuthMetadata): Array<Record<string, string[]>> | undefined {
  if (!auth) {
    return undefined;
  }
  if (auth.scheme === 'admin') {
    return auth.required ? [{ adminBearerAuth: [] }] : [{}, { adminBearerAuth: [] }];
  }
  return auth.required ? [{ bearerAuth: [] }] : [{}, { bearerAuth: [] }];
}

function propertyParameters(
  schema: Record<string, unknown>,
  location: 'query' | 'path',
  pathParameters: Set<string>,
): Record<string, unknown>[] {
  if (schema.type !== 'object') {
    return [];
  }
  const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
  const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
  const parameters: Record<string, unknown>[] = [];
  for (const [name, property] of Object.entries(properties)) {
    if (location === 'path' && !pathParameters.has(name)) {
      continue;
    }
    const parameter: Record<string, unknown> = {
      name,
      in: location,
      required: location === 'path' ? true : required.includes(name),
      schema: property,
    };
    if (location === 'query') {
      if (property.type === 'array') {
        parameter.style = 'form';
        parameter.explode = true;
      } else if (property.type === 'object') {
        parameter.style = 'deepObject';
        parameter.explode = true;
      }
    }
    parameters.push(parameter);
  }
  return parameters;
}

function multipartBody(upload: boolean, bodySchema?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!upload) {
    return bodySchema
      ? { required: true, content: { 'application/json': { schema: bodySchema } } }
      : undefined;
  }
  const properties: Record<string, unknown> = {
    file: { type: 'string', format: 'binary' },
  };
  if (bodySchema?.properties && typeof bodySchema.properties === 'object') {
    Object.assign(properties, bodySchema.properties as Record<string, unknown>);
  }
  return {
    required: true,
    content: {
      'multipart/form-data': {
        schema: { type: 'object', properties, additionalProperties: bodySchema ? false : true },
      },
    },
  };
}

interface DiscoveredOperation {
  operation: OpenApiOperation;
  path: string;
  method: HttpMethod;
}

function discoverOperations(app: Express): DiscoveredOperation[] {
  const appRouter = (app as unknown as { router?: RouterLike }).router;
  if (!appRouter?.stack) {
    return [];
  }

  const discovered: DiscoveredOperation[] = [];
  const operationIds = new Set<string>();

  const addRoute = (
    path: string,
    methods: Record<string, boolean>,
    layers: RouterLayer[],
    inheritedAuth?: OpenApiAuthMetadata,
  ): void => {
    if (path.startsWith('/api-docs') || path.startsWith('/files/')) {
      return;
    }

    let auth = inheritedAuth;
    let upload = false;
    const validations: NonNullable<DocumentedValidationHandler['__openapiValidation']>[] = [];

    for (const layer of layers) {
      const middleware = asMiddleware(layer.handle);
      if (!middleware) {
        continue;
      }
      if (middleware.__openapiAuth) {
        auth = middleware.__openapiAuth;
      }
      if (middleware.__openapiValidation) {
        validations.push(middleware.__openapiValidation);
      }
      if (middleware.name === 'multerMiddleware') {
        upload = true;
      }
    }

    const pathParameters = new Set<string>();
    for (const match of path.matchAll(/\{([^}]+)\}/g)) {
      const name = match[1];
      if (name) {
        pathParameters.add(name);
      }
    }

    for (const method of HTTP_METHODS) {
      if (!methods[method]) {
        continue;
      }

      const parameters: Record<string, unknown>[] = [];
      let bodySchema: Record<string, unknown> | undefined;
      let hasBodyValidation = false;
      let paginated = false;

      for (const validation of validations) {
        const schema = zodSchema(validation.schema);
        if (validation.source === 'body') {
          bodySchema = schema;
          hasBodyValidation = true;
        } else if (validation.source === 'query') {
          const properties = (schema.properties ?? {}) as Record<string, unknown>;
          if ('page' in properties && 'limit' in properties) {
            paginated = true;
          }
          parameters.push(...propertyParameters(schema, 'query', pathParameters));
        } else {
          parameters.push(...propertyParameters(schema, 'path', pathParameters));
        }
      }

      const describedParameters = new Set(
        parameters.filter((parameter) => parameter.in === 'path').map((parameter) => parameter.name),
      );
      for (const name of pathParameters) {
        if (!describedParameters.has(name)) {
          parameters.push({
            name,
            in: 'path',
            required: true,
            schema: { type: 'string' },
          });
        }
      }

      const baseOperationId = operationIdFor(method, path);
      let operationId = baseOperationId;
      let suffix = 2;
      while (operationIds.has(operationId)) {
        operationId = `${baseOperationId}${suffix}`;
        suffix += 1;
      }
      operationIds.add(operationId);

      const successSchemaRef = paginated
        ? '#/components/schemas/PaginatedSuccessResponse'
        : '#/components/schemas/SuccessResponse';
      const responses: Record<string, Record<string, unknown>> = {
        '200': {
          description: paginated ? 'Paginated response' : 'Successful response',
          content: { 'application/json': { schema: { $ref: successSchemaRef } } },
        },
        ...(method === 'post'
          ? {
              '201': {
                description: 'Resource created or action accepted',
                content: { 'application/json': { schema: { $ref: '#/components/schemas/SuccessResponse' } } },
              },
            }
          : {}),
        ...standardErrorResponses(),
      };

      const roleExtension = auth?.roles?.length
        ? auth.scheme === 'admin'
          ? { 'x-required-admin-roles': auth.roles }
          : { 'x-required-customer-roles': auth.roles }
        : {};
      const roleDescription = auth?.roles?.length
        ? `${auth.scheme === 'admin' ? 'Admin' : 'Customer'} roles: ${auth.roles.join(', ')}.`
        : undefined;
      const paginationDescription = paginated
        ? 'Paginated endpoint. Send page and limit query parameters, for example ?page=1&limit=20. The server defaults to page 1 and 20 items when omitted; limit is capped at 100.'
        : undefined;
      const description = [roleDescription, paginationDescription].filter(Boolean).join(' ');

      const operation: OpenApiOperation = {
        tags: tagsFor(path),
        summary: operationSummary(method, path),
        operationId,
        ...(description ? { description } : {}),
        ...(auth ? { security: securityFor(auth) } : {}),
        ...(parameters.length > 0 ? { parameters } : {}),
        ...(hasBodyValidation || upload
          ? { requestBody: multipartBody(upload, bodySchema) }
          : method === 'post' || method === 'put' || method === 'patch'
            ? {}
            : {}),
        responses,
        ...roleExtension,
      } as OpenApiOperation & Record<string, unknown>;

      discovered.push({ operation, path, method });
    }
  };

  const walk = (stack: RouterLayer[], prefix: string, inheritedAuth?: OpenApiAuthMetadata): void => {
    let currentAuth = inheritedAuth;

    for (const layer of stack) {
      if (layer.route) {
        const routePath: unknown = layer.route.path;
        if (typeof routePath === 'string') {
          addRoute(normalizePath(joinPaths(prefix, routePath)), layer.route.methods, layer.route.stack ?? [], currentAuth);
        }
        continue;
      }

      const middleware = asMiddleware(layer.handle);
      if (middleware?.__openapiAuth) {
        currentAuth = middleware.__openapiAuth;
      }

      if (middleware?.stack) {
        const rawPath: unknown = layer.rawPath;
        const segment = typeof rawPath === 'string' && rawPath !== '/' ? rawPath : '';
        walk(middleware.stack, joinPaths(prefix, segment), currentAuth);
      }
    }
  };

  walk(appRouter.stack, '');
  return discovered;
}

export function buildOpenApiDocument(app?: Express): Record<string, unknown> {
  if (app) {
    const generated: Record<string, OpenApiPathItem> = {};
    for (const { operation, path, method } of discoverOperations(app)) {
      const item = generated[path] ?? {};
      if (!paths[path]?.[method]) {
        item[method] = operation;
      }
      generated[path] = item;
    }
    for (const [path, item] of Object.entries(generated)) {
      paths[path] = { ...item, ...(paths[path] ?? {}) };
    }
  }

  const serverUrls = new Set<string>();
  const servers: Array<{ url: string; description: string }> = [];
  const addServer = (url: string, description: string) => {
    const normalized = url.replace(/\/+$/, '');
    if (!normalized || serverUrls.has(normalized)) return;
    serverUrls.add(normalized);
    servers.push({ url: normalized, description });
  };

  addServer(env.APP_BASE_URL, 'Current environment');
  addServer('https://spatryx-estate-backend.onrender.com', 'Live (Render)');
  addServer('http://localhost:4000', 'Local development');

  return {
    openapi: '3.0.3',
    info: {
      title: 'Spatryx API',
      version: '1.0.0',
      description:
        'Spatryx real-estate marketplace and property-services platform API. ' +
        'Customer endpoints accept a customer JWT; admin endpoints require a separate admin JWT ' +
        'with a distinct audience. Use the Authorize button to set a bearer token.',
    },
    servers,
    tags: TAGS,
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Customer access token (buyers/agents).',
        },
        adminBearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Admin access token (separate audience; required for /admin endpoints).',
        },
      },
      schemas: {
        SuccessResponse: successResponseSchema,
        PaginatedSuccessResponse: paginatedSuccessResponseSchema,
        PaginationMeta: paginationMetaSchema,
        ErrorResponse: errorResponse,
        ...schemas,
      },
    },
    paths,
  };
}
