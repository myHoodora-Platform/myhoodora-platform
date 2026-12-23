import { registerDecorator, type ValidationArguments, type ValidationOptions } from "class-validator";
import { blockedSiteIn, blockedSiteMessage } from "./blocked-sites";
import { BLOCKED_TEXT_MESSAGE, isAllowedText } from "./content-filter";

const strings = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

/**
 * On a DTO field people write and others see: the request is refused (400, a message the apps show as
 * written) when the text matches the content filter (content-filter.ts), or links to a site admins
 * blocked (blocked-sites.ts). Works on strings and arrays of strings; anything else is left to the
 * field's other rules.
 */
export function AllowedText(options?: ValidationOptions): PropertyDecorator {
  return (object, propertyName) => {
    registerDecorator({
      name: "allowedText",
      target: object.constructor,
      propertyName: propertyName as string,
      options: {
        message: (args: ValidationArguments) => {
          const site = strings(args.value).map(blockedSiteIn).find(Boolean);
          return site ? blockedSiteMessage(site) : BLOCKED_TEXT_MESSAGE;
        },
        ...options,
      },
      validator: {
        validate(value: unknown) {
          return strings(value).every((v) => isAllowedText(v) && !blockedSiteIn(v));
        },
      },
    });
  };
}
