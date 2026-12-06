const { sqliteTable, text, integer } = require('drizzle-orm/sqlite-core');
module.exports.receiverJob = sqliteTable('receiver_job', {
  id: text('id').primaryKey().notNull(),
  scope: text('scope').notNull(),
  expires: integer('expires').notNull(),
  step: integer('step').notNull().default(0),
  verified: integer('verified').notNull().default(0),
  head: text('head').notNull().default(''),
  acknowledged: integer('acknowledged').notNull().default(0),
  swept: integer('swept').notNull().default(0),
});
const { primaryKey } = require('drizzle-orm/sqlite-core');
const number = (name) => integer(name).notNull();
const zero = (name) => number(name).default(0);
const string = (name) => text(name).notNull();

module.exports.stageGeneration = sqliteTable('stage_generation', {
  version: integer('version').primaryKey().notNull(),
  kid: string('kid').unique(),
});
module.exports.stageJob = sqliteTable('stage_job', {
  id: text('id').primaryKey().notNull(),
  scope: string('scope'),
  security: string('security'),
  actor: string('actor'),
  issued: number('issued'),
  confirmed: number('confirmed'),
  expires: number('expires'),
  generation: number('generation'),
  rev: zero('rev'),
  frames: zero('frames'),
  bytes: zero('bytes'),
  reserved: zero('reserved'),
  head: string('head').default(''),
  cursor: text('cursor'),
  finished: zero('finished'),
  disk: text('disk'),
  delivered: text('delivered'),
  closed: zero('closed'),
});
module.exports.stageSlot = sqliteTable(
  'stage_slot',
  {
    job: string('job'),
    generation: number('generation'),
    rev: number('rev'),
    size: number('size'),
    digest: string('digest'),
    next: text('next'),
    charged: zero('charged'),
  },
  (t) => [primaryKey({ columns: [t.job, t.generation, t.rev] })],
);
module.exports.stageFrame = sqliteTable(
  'stage_frame',
  {
    job: string('job'),
    ordinal: number('ordinal'),
    gen: number('gen'),
    rev: number('rev'),
    digest: string('digest'),
    size: number('size'),
  },
  (t) => [primaryKey({ columns: [t.job, t.ordinal] })],
);
