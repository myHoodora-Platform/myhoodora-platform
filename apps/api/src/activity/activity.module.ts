import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { User, UserSchema } from "../users/schemas/user.schema";
import { ActivityService } from "./activity.service";
import { DailyActivity, DailyActivitySchema } from "./activity.schema";

/** Who opened the app or website each day. Global: AccountGuard notes it on every signed-in request. */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DailyActivity.name, schema: DailyActivitySchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  providers: [ActivityService],
  exports: [ActivityService],
})
export class ActivityModule {}
