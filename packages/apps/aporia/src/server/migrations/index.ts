import type { Migration } from '@cortex/platform-db';
import { m0001 } from './0001_schema';
import { m0002 } from './0002_seed';
import { m0003 } from './0003_session_start';
import { m0004 } from './0004_atlas';
import { m0005 } from './0005_dialog';
import { m0006 } from './0006_rules';
import { m0007 } from './0007_rule_author_name';
import { m0008 } from './0008_translations';
import { m0009 } from './0009_rule_status';
import { m0010 } from './0010_spread_slots';
import { m0011 } from './0011_card_author';
import { m0012 } from './0012_atlas_insight';

export const migrations: readonly Migration[] = [m0001, m0002, m0003, m0004, m0005, m0006, m0007, m0008, m0009, m0010, m0011, m0012];
