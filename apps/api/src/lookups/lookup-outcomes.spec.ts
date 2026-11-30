import { ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { InternalLookupOutcomesController, type LookupOutcomesService } from "./lookup-outcomes.module";

describe("InternalLookupOutcomesController", () => {
  const body = { outcome: "not_found" as const, city: "Lagos", area: "Magodo GRA" };
  const controller = (key: string | undefined) => {
    const outcomes = { count: jest.fn() };
    const config = { get: () => key } as unknown as ConfigService;
    return { c: new InternalLookupOutcomesController(outcomes as unknown as LookupOutcomesService, config), outcomes };
  };

  it("with no key set on the API, counts nothing (503), whatever is sent", async () => {
    const { c, outcomes } = controller(undefined);
    await expect(c.count("anything", body)).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(c.count(undefined, body)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(outcomes.count).not.toHaveBeenCalled();
  });

  it("counts only with the exact key", async () => {
    const { c, outcomes } = controller("secret-key");
    await expect(c.count("secret-kez", body)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(c.count("", body)).rejects.toBeInstanceOf(UnauthorizedException);
    await c.count("secret-key", body);
    expect(outcomes.count).toHaveBeenCalledWith(body);
  });
});
