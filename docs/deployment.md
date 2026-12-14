# Free hosted demo

Use one Supabase Free project for PostgreSQL and private document storage, a Render Free web service for FastAPI, and Vercel Hobby for a personal, non-commercial Next.js demo. Keep the local Docker setup available for the reviewer.

## Supabase

1. Create an isolated Free project. In **Connect**, copy the **Session pooler** connection string on port 5432. Insert your database password, URL-encode it if needed, and set `sslmode=require`. The migrations and backend can share this URL. [Supabase connection instructions](https://supabase.com/docs/guides/database/connecting-to-postgres)
2. Under **Storage**, create a private bucket named `krushi-documents`. In Storage S3 settings, generate an access key pair and copy the S3 endpoint and region. Keep the credentials on the backend. FastAPI checks application permissions before reading files. [Supabase S3 authentication](https://supabase.com/docs/guides/storage/s3/authentication)

## Render

Deploy the repository as a Blueprint using `render.yaml`. The Blueprint explicitly selects the Free plan. Set these environment variables when configuring the service.

| Variable | Value |
|---|---|
| `DATABASE_URL` | The Supabase session pooler URL |
| `ORIGIN` | Your final Vercel HTTPS URL without a trailing slash |
| `PASSWORD` | A password for the synthetic demo officer accounts |
| `BUCKET` | `krushi-documents` |
| `S3_ENDPOINT` | The S3 endpoint shown in Supabase settings |
| `AWS_DEFAULT_REGION` | The region shown next to the S3 endpoint |
| `AWS_ACCESS_KEY_ID` | The Supabase S3 access key ID |
| `AWS_SECRET_ACCESS_KEY` | The Supabase S3 secret access key |

Render generates `SECRET`. The image applies migrations and loads synthetic demo cases on startup. Leave AI keys unset for the hosted assignment. The `AWS_*` variables carry the Supabase credentials used by the S3-compatible client. Configure the bucket before the first deploy so files and database metadata start in the same environment.

## Vercel

Import the repository and set **Root Directory** to `frontend`. Set `API_ORIGIN` to your Render API HTTPS URL and deploy. If your Vercel URL changes, update `ORIGIN` on Render. Use the stable deployment URL when demonstrating login and document previews. [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)

Confirm that Render's `/ready` responds. Sign in through Vercel, upload a synthetic PDF under 4 MB, and open its preview. Restart the Render service and check the same preview again to verify that files persist in Supabase. Run this check before sharing the URL.

Render Free goes idle after 15 minutes and can take around a minute to wake. Its local filesystem is temporary. Free Render Postgres expires after 30 days, so the database in this setup is hosted on Supabase. Supabase Free currently includes 500 MB of database space and 1 GB of file storage and may pause an inactive project after a week. Vercel Hobby is for personal, non-commercial use. [Render Free limits](https://render.com/docs/free) · [Supabase Free limits](https://supabase.com/pricing) · [Vercel Hobby terms](https://vercel.com/docs/plans/hobby)
