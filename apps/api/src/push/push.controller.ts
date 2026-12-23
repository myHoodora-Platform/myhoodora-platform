import { Body, Controller, Delete, HttpCode, HttpStatus, Param, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { IsIn, IsMongoId, IsString, MaxLength, MinLength } from "class-validator";
import { AllowSuspended, CurrentViewer, type Viewer } from "../shared/auth/viewer";
import { ApiStandardErrors } from "../shared/http/api-docs";
import { PUSH_PLATFORMS, type PushPlatform } from "./push-device.schema";
import { PushService } from "./push.service";

export class RegisterDeviceDto {
  @IsString()
  @MinLength(1)
  /** An Expo token, or a browser's PushSubscription as JSON. */
  @MaxLength(1500)
  token!: string;

  @IsIn(PUSH_PLATFORMS)
  platform!: PushPlatform;
}

export class PushOpenedDto {
  /** `data.pushId` from the push. */
  @IsMongoId()
  id!: string;
}

/**
 * Contract §30. The mobile app registers its push token after sign-in (and on each launch), and
 * removes it on logout. Open to suspended accounts: the notice that says why is a notification too.
 */
@ApiTags("push")
@ApiBearerAuth("firebase-jwt")
@ApiStandardErrors()
@Controller("push")
export class PushController {
  constructor(private readonly push: PushService) {}

  @Put("devices")
  @AllowSuspended()
  @Throttle({ medium: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Register this phone for push (idempotent)" })
  @ApiNoContentResponse()
  async register(@CurrentViewer() viewer: Viewer, @Body() body: RegisterDeviceDto): Promise<void> {
    await this.push.register(viewer.uid, body.token, body.platform);
  }

  @Delete("devices/:token")
  @AllowSuspended()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Stop pushes to this phone (logout). URL-encode the token" })
  @ApiNoContentResponse()
  async unregister(@CurrentViewer() viewer: Viewer, @Param("token") token: string): Promise<void> {
    await this.push.unregister(viewer.uid, token);
  }

  @Post("opened")
  @AllowSuspended()
  @Throttle({ medium: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "The app was opened by tapping this push (counted once per person)" })
  @ApiNoContentResponse()
  async opened(@CurrentViewer() viewer: Viewer, @Body() body: PushOpenedDto): Promise<void> {
    await this.push.opened(viewer.uid, body.id);
  }
}
