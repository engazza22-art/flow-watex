# Flow

Full-stack starter workspace built with **React (TypeScript + Vite)** and **ASP.NET Core (.NET 10 Web API)**.

## Structure

- `Flow.slnx` — .NET solution
- `backend/Flow.Api` — ASP.NET Core Web API (`http://localhost:5084`, `GET /api/health`)
- `frontend` — React + TypeScript + Vite (`http://localhost:5173`, proxying `/api` to `http://localhost:5084`)

## Features

- Role-based login portals (Employee / Management) with JWT auth.
- Management can create accounts, enable/disable them, and reset passwords.
- Management can browse every company project and add new projects (`GET/POST /api/projects`).

## Run Locally

### Backend (.NET)
```powershell
dotnet run --project backend/Flow.Api
```

### Frontend (React)
```powershell
cd frontend
npm run dev
```
