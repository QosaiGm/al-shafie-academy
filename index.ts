import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const authorization = req.headers.get('Authorization')
  if (!authorization) return json({ error: 'Sign in as a teacher to upload videos.' }, 401)

  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const libraryId = Deno.env.get('BUNNY_LIBRARY_ID')
  const bunnyApiKey = Deno.env.get('BUNNY_STREAM_API_KEY')
  if (!url || !anonKey || !serviceKey || !libraryId || !bunnyApiKey) {
    return json({ error: 'Video upload is not configured. Set BUNNY_LIBRARY_ID and BUNNY_STREAM_API_KEY in Supabase Edge Function secrets.' }, 503)
  }

  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } })
  const { data: { user }, error: authError } = await caller.auth.getUser()
  if (authError || !user) return json({ error: 'Your sign-in session is invalid. Sign in again.' }, 401)
  const admin = createClient(url, serviceKey)
  const { data: profile, error: profileError } = await admin.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (profileError || !['teacher', 'admin'].includes(profile?.role ?? '')) return json({ error: 'Teacher access required.' }, 403)

  let body: { action?: unknown; title?: unknown }
  try { body = await req.json() } catch { return json({ error: 'Invalid request body.' }, 400) }
  if (body.action !== 'create_upload' || typeof body.title !== 'string' || !body.title.trim() || body.title.length > 250) {
    return json({ error: 'Enter a lesson title before uploading.' }, 400)
  }

  const createResponse = await fetch(`https://video.bunnycdn.com/library/${encodeURIComponent(libraryId)}/videos`, {
    method: 'POST',
    headers: { AccessKey: bunnyApiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ title: body.title.trim() }),
  })
  const videoData = await createResponse.json().catch(() => null)
  if (!createResponse.ok) {
    console.error('Bunny video creation failed', createResponse.status, videoData)
    return json({ error: `Bunny rejected video creation (HTTP ${createResponse.status}). Check the Stream API key and library ID.` }, 502)
  }
  const videoId = typeof videoData?.guid === 'string' ? videoData.guid : typeof videoData?.videoId === 'string' ? videoData.videoId : ''
  if (!videoId) return json({ error: 'Bunny created no video ID. Check the Stream API response.' }, 502)

  const expiresAt = Math.floor(Date.now() / 1000) + 24 * 60 * 60
  const signatureInput = `${libraryId}${bunnyApiKey}${expiresAt}${videoId}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signatureInput))
  const signature = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  return json({ video_id: videoId, library_id: libraryId, signature, expires_at: expiresAt, upload_endpoint: 'https://video.bunnycdn.com/tusupload' })
})
