import { NextRequest, NextResponse } from 'next/server';

interface VideoItem {
  title: string;
  videoId: string;
  thumbnail: string;
  duration: number;
}

function parseDuration(iso: string): number {
  const match = iso.match(/PT(\d+H)?(\d+M)?(\d+S)?/);
  if (!match) return 0;

  const hours = match[1] ? parseInt(match[1]) : 0;
  const minutes = match[2] ? parseInt(match[2]) : 0;
  const seconds = match[3] ? parseInt(match[3]) : 0;

  return hours * 60 + minutes + seconds / 60;
}

async function fetchDurationsForBatch(
  videoIds: string[],
  apiKey: string,
): Promise<Record<string, number>> {
  const res = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${videoIds.join(',')}&key=${apiKey}`,
  );
  const data = await res.json();

  const map: Record<string, number> = {};
  for (const item of data.items ?? []) {
    map[item.id] = parseDuration(item.contentDetails.duration);
  }
  return map;
}

export async function POST(req: NextRequest) {
  const { playlistId } = await req.json();
  const API_KEY = process.env.YOUTUBE_API_KEY;

  const allVideos: Omit<VideoItem, 'duration'>[] = [];
  let nextPageToken = '';

  try {
    // STEP 1: Get all playlist items (paginated)
    do {
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${playlistId}&maxResults=50&pageToken=${nextPageToken}&key=${API_KEY}`,
      );
      const data = await res.json();

      for (const item of data.items ?? []) {
        allVideos.push({
          title: item.snippet.title,
          videoId: item.contentDetails.videoId,
          thumbnail: item.snippet.thumbnails?.medium?.url ?? '',
        });
      }

      nextPageToken = data.nextPageToken ?? '';
    } while (nextPageToken);

    // STEP 2: Fetch durations in batches of 50
    const durationMap: Record<string, number> = {};
    for (let i = 0; i < allVideos.length; i += 50) {
      const batch = allVideos.slice(i, i + 50).map((v) => v.videoId);
      const batchMap = await fetchDurationsForBatch(batch, API_KEY!);
      Object.assign(durationMap, batchMap);
    }

    // STEP 3: Attach durations
    const finalVideos: VideoItem[] = allVideos.map((v) => ({
      ...v,
      duration: durationMap[v.videoId] ?? 0,
    }));

    return NextResponse.json({ videos: finalVideos });
  } catch (error) {
    console.error('Playlist fetch error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch playlist' },
      { status: 500 },
    );
  }
}
