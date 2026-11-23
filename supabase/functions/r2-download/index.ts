import { AwsClient } from "https://esm.sh/aws4fetch@1.0.19";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { fileKey } = await req.json();

    const accountId = Deno.env.get('R2_ACCOUNT_ID')!;
    const accessKeyId = Deno.env.get('R2_ACCESS_KEY_ID')!;
    const secretAccessKey = Deno.env.get('R2_SECRET_ACCESS_KEY')!;
    const bucketName = Deno.env.get('R2_BUCKET_NAME')!;

    const r2 = new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: "s3",
      region: "auto",
    });

    // R2 Endpoint for DOWNLOADING (GET request)
    const endpoint = `https://${accountId}.r2.cloudflarestorage.com/${bucketName}/${fileKey}`;
    const url = new URL(endpoint);
    
    // Link expires in 1 hour (3600 seconds)
    url.searchParams.set('X-Amz-Expires', '3600');
    
    const signed = await r2.sign(new Request(url, { method: 'GET' }), {
      aws: { signQuery: true },
    });

    return new Response(JSON.stringify({ downloadUrl: signed.url }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    });
  }
});
