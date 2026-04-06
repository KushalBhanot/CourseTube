import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextRequest, NextResponse } from 'next/server';

// GET /api/progress?playlistDbId=xxx
export async function GET(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const playlistDbId = searchParams.get('playlistDbId');

  if (!playlistDbId) {
    return NextResponse.json(
      { error: 'Missing playlistDbId' },
      { status: 400 },
    );
  }

  // Get all video IDs for this playlist, then fetch progress
  const { data: videos } = await supabase
    .from('videos')
    .select('id')
    .eq('playlist_id', playlistDbId);

  if (!videos?.length) {
    return NextResponse.json({ progress: {} });
  }

  const videoIds = videos.map((v) => v.id);

  const { data: progressRows } = await supabase
    .from('progress')
    .select('video_id, completed')
    .eq('user_id', user.id)
    .in('video_id', videoIds);

  const progress: Record<string, boolean> = {};
  for (const row of progressRows ?? []) {
    progress[row.video_id] = row.completed;
  }

  return NextResponse.json({ progress });
}

// POST /api/progress
// body: { videoDbId, completed }
export async function POST(req: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { videoDbId, completed } = await req.json();

  if (!videoDbId || typeof completed !== 'boolean') {
    return NextResponse.json(
      { error: 'Missing or invalid fields' },
      { status: 400 },
    );
  }

  const { error } = await supabase.from('progress').upsert(
    {
      user_id: user.id,
      video_id: videoDbId,
      completed,
      completed_at: completed ? new Date().toISOString() : null,
    },
    { onConflict: 'user_id,video_id' },
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
