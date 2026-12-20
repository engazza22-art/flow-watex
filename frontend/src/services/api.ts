import type {
  AddProjectEmployeesRequest,
  CreateProjectRequest,
  CreateTaskRequest,
  CreateUserRequest,
  HealthStatus,
  LoginRequest,
  LoginResponse,
  Project,
  ProjectTask,
  TaskStatus,
  UserProfile,
  UserRole,
} from '../types/auth'

export class ApiError extends Error {
  status: number
  code?: string
  accountRole?: UserRole

  constructor(message: string, status: number, code?: string, accountRole?: UserRole) {
    super(message)
    this.status = status
    this.code = code
    this.accountRole = accountRole
  }
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, options)
  } catch {
    throw new ApiError('Network unreachable', 0, 'NETWORK_ERROR')
  }

  const contentType = response.headers.get('content-type') ?? ''
  const isJson = contentType.includes('application/json')
  const body = isJson ? await response.json().catch(() => null) : null

  if (!response.ok) {
    const code = typeof body?.code === 'string' ? body.code : undefined
    const accountRole =
      body?.accountRole === 'Employee' || body?.accountRole === 'Management'
        ? body.accountRole
        : undefined
    const message =
      typeof body?.message === 'string'
        ? body.message
        : `HTTP ${response.status}`
    throw new ApiError(message, response.status, code, accountRole)
  }

  return body as T
}

export function fetchHealthApi(): Promise<HealthStatus> {
  return requestJson<HealthStatus>('/api/health')
}

export function loginApi(payload: LoginRequest): Promise<LoginResponse> {
  return requestJson<LoginResponse>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function fetchMeApi(token: string): Promise<UserProfile> {
  return requestJson<UserProfile>('/api/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
  })
}

export function fetchUsersApi(token: string): Promise<UserProfile[]> {
  return requestJson<UserProfile[]>('/api/users', {
    headers: { Authorization: `Bearer ${token}` },
  })
}

export function createUserApi(token: string, payload: CreateUserRequest): Promise<UserProfile> {
  return requestJson<UserProfile>('/api/users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
}

export function updateUserStatusApi(
  token: string,
  userId: string,
  isActive: boolean,
): Promise<UserProfile> {
  return requestJson<UserProfile>(`/api/users/${userId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ isActive }),
  })
}

export function resetUserPasswordApi(
  token: string,
  userId: string,
  newPassword: string,
): Promise<{ message: string }> {
  return requestJson<{ message: string }>(`/api/users/${userId}/reset-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ newPassword }),
  })
}

export function fetchProjectsApi(token: string): Promise<Project[]> {
  return requestJson<Project[]>('/api/projects', {
    headers: { Authorization: `Bearer ${token}` },
  })
}

export function createProjectApi(token: string, payload: CreateProjectRequest): Promise<Project> {
  return requestJson<Project>('/api/projects', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
}

export function approveProjectApi(token: string, projectId: string): Promise<Project> {
  return requestJson<Project>(`/api/projects/${projectId}/approve`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}

export function deleteProjectApi(token: string, projectId: string): Promise<void> {
  return requestJson<void>(`/api/projects/${projectId}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}

export function addProjectEmployeesApi(
  token: string,
  projectId: string,
  payload: AddProjectEmployeesRequest,
): Promise<Project> {
  return requestJson<Project>(`/api/projects/${projectId}/employees`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
}

export function createTaskApi(
  token: string,
  projectId: string,
  payload: CreateTaskRequest,
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(`/api/projects/${projectId}/tasks`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
}

export function updateTaskApi(
  token: string,
  projectId: string,
  taskId: string,
  payload: {
    title: string
    description: string
    startDate: string | null
    deliveryDate: string | null
  },
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(`/api/projects/${projectId}/tasks/${taskId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
}

export function startTaskApi(
  token: string,
  projectId: string,
  taskId: string,
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(`/api/projects/${projectId}/tasks/${taskId}/start`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
}

export function updateTaskAssigneesApi(
  token: string,
  projectId: string,
  taskId: string,
  employeeIds: string[],
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(
    `/api/projects/${projectId}/tasks/${taskId}/assignees`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ employeeIds }),
    },
  )
}

export function updateTaskStatusApi(
  token: string,
  projectId: string,
  taskId: string,
  status: TaskStatus,
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(`/api/projects/${projectId}/tasks/${taskId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status }),
  })
}

export function addTaskDailyReportApi(
  token: string,
  projectId: string,
  taskId: string,
  payload: { reportDate?: string | null; completionPercent: number; summary: string },
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(`/api/projects/${projectId}/tasks/${taskId}/reports`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
}

export function approveTaskDailyReportApi(
  token: string,
  projectId: string,
  taskId: string,
  reportId: string,
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(
    `/api/projects/${projectId}/tasks/${taskId}/reports/${reportId}/approve`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  )
}

export function addTaskCommentApi(
  token: string,
  projectId: string,
  taskId: string,
  payload: { content: string; priority: import('../types/auth').TaskCommentPriority },
): Promise<ProjectTask> {
  return requestJson<ProjectTask>(`/api/projects/${projectId}/tasks/${taskId}/comments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
}

export function fetchMissionsApi(token: string): Promise<import('../types/auth').Mission[]> {
  return requestJson<import('../types/auth').Mission[]>('/api/missions', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}

export function fetchMissionByIdApi(
  token: string,
  missionId: string,
): Promise<import('../types/auth').Mission> {
  return requestJson<import('../types/auth').Mission>(`/api/missions/${missionId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}

export function createMissionApi(
  token: string,
  payload: import('../types/auth').CreateMissionPayload,
): Promise<import('../types/auth').Mission> {
  const formData = new FormData()
  formData.append('employeeId', payload.employeeId)
  if (payload.projectId) {
    formData.append('projectId', payload.projectId)
  }
  if (payload.projectName?.trim()) {
    formData.append('projectName', payload.projectName.trim())
  }
  if (payload.title?.trim()) {
    formData.append('title', payload.title.trim())
  }
  formData.append('location', payload.location.trim())
  formData.append('scheduledAt', payload.scheduledAt)
  if (payload.clientName?.trim()) {
    formData.append('clientName', payload.clientName.trim())
  }
  formData.append('clientContact', payload.clientContact.trim())
  if (payload.brief?.trim()) {
    formData.append('brief', payload.brief.trim())
  }
  if (payload.status) {
    formData.append('status', payload.status)
  }
  for (const file of payload.files) {
    formData.append('files', file)
  }

  return requestJson<import('../types/auth').Mission>('/api/missions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  })
}

export function addMissionFilesApi(
  token: string,
  missionId: string,
  files: File[],
): Promise<import('../types/auth').Mission> {
  const formData = new FormData()
  for (const file of files) {
    formData.append('files', file)
  }

  return requestJson<import('../types/auth').Mission>(`/api/missions/${missionId}/files`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  })
}

export function updateMissionStatusApi(
  token: string,
  missionId: string,
  status: import('../types/auth').MissionStatus,
): Promise<import('../types/auth').Mission> {
  return requestJson<import('../types/auth').Mission>(`/api/missions/${missionId}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ status }),
  })
}

export function addMissionTaskApi(
  token: string,
  missionId: string,
  title: string,
): Promise<import('../types/auth').Mission> {
  return requestJson<import('../types/auth').Mission>(`/api/missions/${missionId}/tasks`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ title }),
  })
}

export function toggleMissionTaskApi(
  token: string,
  missionId: string,
  taskId: string,
  isCompleted: boolean,
): Promise<import('../types/auth').Mission> {
  return requestJson<import('../types/auth').Mission>(
    `/api/missions/${missionId}/tasks/${taskId}`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ isCompleted }),
    },
  )
}

export function updateMissionBriefApi(
  token: string,
  missionId: string,
  brief: string,
): Promise<import('../types/auth').Mission> {
  return requestJson<import('../types/auth').Mission>(`/api/missions/${missionId}/brief`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ brief }),
  })
}

export function addMissionNoteApi(
  token: string,
  missionId: string,
  content: string,
): Promise<import('../types/auth').Mission> {
  return requestJson<import('../types/auth').Mission>(`/api/missions/${missionId}/notes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ content }),
  })
}

export function updateMissionClientContactApi(
  token: string,
  missionId: string,
  clientName: string,
  clientContact: string,
): Promise<import('../types/auth').Mission> {
  return requestJson<import('../types/auth').Mission>(
    `/api/missions/${missionId}/client-contact`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ clientName, clientContact }),
    },
  )
}

export function convertMissionToProjectApi(
  token: string,
  missionId: string,
): Promise<{
  project: import('../types/auth').Project
  mission: import('../types/auth').Mission
}> {
  return requestJson<{
    project: import('../types/auth').Project
    mission: import('../types/auth').Mission
  }>(`/api/missions/${missionId}/convert-to-project`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}

export async function downloadProjectFileApi(
  token: string,
  projectId: string,
  fileId: string,
  fileName: string,
): Promise<void> {
  const response = await fetch(`/api/projects/${projectId}/files/${fileId}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) {
    throw new ApiError('Failed to download file.', response.status)
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export async function downloadMissionFileApi(
  token: string,
  missionId: string,
  fileId: string,
  fileName: string,
): Promise<void> {
  const response = await fetch(`/api/missions/${missionId}/files/${fileId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!response.ok) {
    throw new Error('FILE_NOT_FOUND')
  }

  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(objectUrl)
}

export function fetchNotificationsApi(
  token: string,
): Promise<import('../types/auth').NotificationFeedResponse> {
  return requestJson<import('../types/auth').NotificationFeedResponse>('/api/notifications', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}

export function markNotificationReadApi(
  token: string,
  notificationId: string,
): Promise<import('../types/auth').EmployeeNotification> {
  return requestJson<import('../types/auth').EmployeeNotification>(
    `/api/notifications/${notificationId}/read`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  )
}

export function markAllNotificationsReadApi(token: string): Promise<{ updatedCount: number }> {
  return requestJson<{ updatedCount: number }>('/api/notifications/read-all', {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
}
