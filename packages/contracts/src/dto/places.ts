import type { VideoFeedItemDto } from './video.js';

export type PlaceCategory = 'ISLAND' | 'HERITAGE' | 'CULINARY' | 'NATURE' | 'CITY' | 'OTHER';

export interface PlaceDetailDto {
  id: string;
  slug: string;
  name: string;
  region: string;
  countryCode: string;
  category: PlaceCategory;
  description: string | null;
  coverUrl: string | null;
  coverThumbhash: string | null;
  latitude: number;
  longitude: number;
  distanceKm?: number;
  isVerified: boolean;
  isFeatured: boolean;
  videosCount: number;
  createdAt: string;
}

export interface CuratedCollectionDto {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  coverUrl: string | null;
  regionTag: string | null;
  placeId: string | null;
  isPublished: boolean;
  sortOrder: number;
  videosCount: number;
  videos?: VideoFeedItemDto[];
  createdAt: string;
}
