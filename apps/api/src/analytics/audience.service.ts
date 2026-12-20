import { Injectable } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import type { Connection } from "mongoose";
import { HOOD_TEAM_UID } from "../hood-content/domain/hood-team";

export interface Audience {
  everyone: boolean;
  /** Accounts not counted: staff, test accounts, people in demo Hoods, and always the Hood Team. */
  uids: string[];
  /** Demo Hoods (`reviewDemo`): their posts and places aren't counted either. */
  demoHoods: string[];
  left: { staff: number; test: number; demo: number };
}

const CACHE_MS = 60_000;

/**
 * Who the admin's figures are about: real neighbours. Staff, accounts marked as test accounts (Admin →
 * Insights), everyone in a demo Hood (app store review) and the Hood Team are left out unless `everyone`
 * is asked for. The one definition every figure uses, so they agree with each other.
 */
@Injectable()
export class AudienceService {
  private cache: { at: number; value: Omit<Audience, "everyone"> } | null = null;

  constructor(@InjectConnection() private readonly connection: Connection) {}

  async get(everyone = false): Promise<Audience> {
    const base = await this.load();
    return everyone ? { everyone, uids: [HOOD_TEAM_UID], demoHoods: [], left: { staff: 0, test: 0, demo: 0 } } : { everyone, ...base };
  }

  /** A filter on a uid field: leaves out whoever isn't counted. */
  async uidFilter(field: string, everyone = false): Promise<Record<string, unknown>> {
    return { [field]: { $nin: (await this.get(everyone)).uids } };
  }

  /** Forget the cached lists (after marking a test account). */
  invalidate() {
    this.cache = null;
  }

  private async load(): Promise<Omit<Audience, "everyone">> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.value;
    const users = this.connection.collection("users");
    const demoHoods = (await this.connection.collection("neighborhoods").find({ reviewDemo: true }).project<{ _id: unknown }>({ _id: 1 }).toArray()).map((h) => String(h._id));
    const uids = async (filter: Record<string, unknown>) => (await users.find(filter).project<{ uid: string }>({ uid: 1, _id: 0 }).toArray()).map((u) => u.uid);
    const [staff, test, demo] = await Promise.all([
      uids({ role: { $in: ["moderator", "admin", "owner"] } }),
      uids({ testAccount: true }),
      demoHoods.length ? uids({ neighborhoodId: { $in: demoHoods } }) : Promise.resolve([] as string[]),
    ]);
    const value = { uids: [...new Set([HOOD_TEAM_UID, ...staff, ...test, ...demo])], demoHoods, left: { staff: staff.length, test: test.length, demo: demo.length } };
    this.cache = { at: Date.now(), value };
    return value;
  }
}
