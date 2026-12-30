// The PUBLIC shape of the gamenet content (what /api/gamenet and getGamenetContent() return).
// Internal fields (isActive, createdAt, ...) are left out. Ids are UUID strings.
import type { AccentColor, EventStatus, RegistrationMode, VideoCategory } from "./resources";
import type { VideoProvider } from "./video";

export type PublicSlide = {
  id: string;
  badge: string;
  title: string;
  description: string;
  buttonText: string; // empty = no button
  buttonLink: string;
  videoUrl: string; // clip that plays automatically (muted, looping); empty = poster only
  posterUrl: string; // shown while the clip loads, or alone when there is no clip
};

export type PublicNews = {
  id: string;
  category: string;
  color: AccentColor;
  title: string;
  summary: string;
  linkText: string;
  linkUrl: string;
  publishedAt: string; // ISO; the UI shows it as a Jalali date
};

export type PublicGame = {
  id: string;
  title: string;
  category: string;
  description: string;
  videoUrl: string; // clip that plays automatically (muted, looping, no controls); empty = picture only
  imageUrl: string; // shown while the clip loads, or alone when there is no clip
};

export type PublicEvent = {
  id: string;
  status: EventStatus; // effective status: the admin's choice corrected by capacity and start time
  gameName: string;
  title: string;
  description: string;
  prizePool: number | null; // toman
  capacityTotal: number | null;
  capacityFilled: number; // places taken: manual + confirmed + pending site registrations
  startAt: string; // ISO
  accent: AccentColor;
  registration: RegistrationMode; // "site" = register on the page, "link" = the button opens buttonLink
  canRegister: boolean; // true only for registration "site" while the event is open with a free place
  buttonText: string;
  buttonLink: string;
};

export type PublicVideo = {
  id: string;
  title: string;
  category: VideoCategory;
  provider: VideoProvider;
  embedUrl: string; // iframe src (aparat/youtube) or <video> src (file)
  thumbnailUrl: string;
  duration: string;
  views: number;
};

export type GamenetContent = {
  slides: PublicSlide[];
  news: PublicNews[];
  games: PublicGame[];
  events: PublicEvent[];
  videos: PublicVideo[];
};
