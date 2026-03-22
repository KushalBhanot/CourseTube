import { NextRequest, NextResponse } from 'next/server';

// In-memory store (replace with a DB like Postgres/SQLite for persistence)
// Key: `${playlistId}:${videoId}`, Value: boolean
const progressStore = new Map<string, boolean>();

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const playlistId = searchParams.get('playlistId');

  if (!playlistId) {
    return NextResponse.json({ error: 'Missing playlistId' }, { status: 400 });
  }

  const progress: Record<string, boolean> = {};

  for (const [key, value] of progressStore.entries()) {
    if (key.startsWith(`${playlistId}:`)) {
      const videoId = key.split(':')[1];
      progress[videoId] = value;
    }
  }

  return NextResponse.json({ progress });
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { playlistId, videoId, completed } = body;

  if (!playlistId || !videoId || typeof completed !== 'boolean') {
    return NextResponse.json(
      { error: 'Missing or invalid fields' },
      { status: 400 },
    );
  }

  const key = `${playlistId}:${videoId}`;
  progressStore.set(key, completed);

  return NextResponse.json({ success: true, key, completed });
}
