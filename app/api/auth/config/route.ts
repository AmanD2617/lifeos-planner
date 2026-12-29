export const runtime = 'nodejs';

export function GET() {
  return Response.json(
    {
      emailAuth: process.env.EMAIL_AUTH === 'true',
      multiUser: process.env.MULTI_USER === 'true',
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'private, no-store',
      },
    },
  );
}
