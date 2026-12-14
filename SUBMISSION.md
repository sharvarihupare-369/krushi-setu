# Krushi Setu assignment

Krushi Setu is a bilingual prototype for managing drip irrigation applications. It demonstrates document review, officer assignment, field inspection, subsidy recommendation, final decisions, and an audit trail. The dataset is synthetic.

## Run the demo

Install Docker with Docker Compose. Open a terminal in this folder and run:

```sh
sed "s/^SECRET=$/SECRET=$(openssl rand -hex 32)/" .env.example > .env
docker compose up --build
```

Open [Krushi Setu](http://localhost:3000). The first startup builds the services, applies the database migrations, and loads the sample cases. The API documentation is available locally. [Swagger UI](http://localhost:8000/docs)

| Demo role | Email |
|---|---|
| Taluka Officer | `taluka@krushisetu.demo` |
| Field Officer | `field@krushisetu.demo` |
| District Officer | `district@krushisetu.demo` |

Each sample account uses the demo password `Reviewer123!`. For a walkthrough, sign in as the Taluka Officer and open **Applications**. Open **KS-1001** to review a case in document verification. Switch to the Field Officer to see assigned inspections, or the District Officer to see cases awaiting final review.

Document uploads use the local Docker volume. The demo works with the AI API key left blank. The implementation notes explain how to create an administrator locally for account review and scheme configuration. [Setup and implementation notes](README.md)

The repository also includes a hosted demo guide for Render Free, Vercel Hobby, and Supabase Free. [Free deployment guide](docs/deployment.md)
