import { describe, expect, it } from "vitest";
import {
  isValidLink,
  isValidLocationLink,
  looksLikeLink,
} from "./location-link";

const TEAMS =
  "https://teams.microsoft.com/l/meetup-join/19%3ameeting_NTk4MzVmM2ItMmQxMy00NWI5LThkOTMtOTE3ODMyYWU2NWIw%40thread.v2/0?context=%7b%22Tid%22%3a%22d8b0675b-bea4-4002-9289-1da6ecc1ab6c%22%2c%22Oid%22%3a%22e8b8fc2f-a4f6-4214-a4d3-66350c6ef3df%22%7d";

describe("interview location or link", () => {
  it.each([
    TEAMS,
    "https://us02web.zoom.us/j/81234567890?pwd=aBcD1234.1",
    "https://meet.google.com/abc-defg-hij",
    "https://www.google.com/maps/place/Alexanderplatz,+10178+Berlin/@52.52,13.41,17z",
    "zoom.us/j/81234567890",
    "  https://meet.google.com/abc-defg-hij  ",
  ])("accepts the link %s", (link) => {
    expect(looksLikeLink(link)).toBe(true);
    expect(isValidLocationLink(link)).toBe(true);
  });

  it.each(["", "Main St. 5/2, Berlin", "Office, 3rd floor", "Phone call"])(
    "accepts the address %j",
    (address) => {
      expect(looksLikeLink(address)).toBe(false);
      expect(isValidLocationLink(address)).toBe(true);
    },
  );

  it.each([
    "https://",
    "https://meet",
    "https://meet .google.com/x",
    "ftp://files.example.com/a",
    "javascript://x.com/%0aalert(1)",
  ])("rejects %s", (bad) => {
    expect(isValidLink(bad)).toBe(false);
    expect(isValidLocationLink(bad)).toBe(false);
  });
});
