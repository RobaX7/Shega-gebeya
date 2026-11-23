import { AwsClient } from "https://esm.sh/aws4fetch@1.0.19";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { fileName, contentType } = await req.json();

    // YOUR CLOUDFLARE R2 CREDENTIALS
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

    // R2 Endpoint for uploading
    const endpoint = `https://${accountId}.r2.cloudflarestorage.com/${bucketName}/${fileName}`;

    // Generate a pre-signed URL valid for 15 minutes
    const url = new URL(endpoint);
    url.searchParams.set('X-Amz-Expires', '900');
    const signed = await r2.sign(new Request(url, { method: 'PUT' }), {
      aws: { signQuery: true },
    });

    return new Response(JSON.stringify({ uploadUrl: signed.url, fileKey: fileName }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    });
  }
});
