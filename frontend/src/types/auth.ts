export type UserRole = 'Employee' | 'Management'
export type JobTitle = 'Engineer' | 'Technician' | 'Worker' | 'Assistant'

export type Language = 'ar' | 'en'

export type AppRoute = 'home' | 'dashboard' | 'reports' | 'missions' | 'employees' | 'project-new'

export interface UserProfile {
  id: string
  username: string
  fullName: string
  role: UserRole
  jobTitle: JobTitle | ''
  department: string
  isActive: boolean
  createdAtUtc: string
  lastLoginAtUtc: string | null
}

export interface LoginRequest {
  username: string
  password: string
  portal: UserRole
}

export interface LoginResponse {
  token: string
  expiresAtUtc: string
  user: UserProfile
}

export interface CreateUserRequest {
  username: string
  fullName: string
  role: UserRole
  jobTitle: JobTitle
  department: string
  password: string
}

export type ProjectStatus = 'New' | 'InProgress' | 'Completed' | 'OnHold'
export type TaskStatus = 'Todo' | 'InProgress' | 'Done'

export interface ProjectMember {
  id: string
  fullName: string
  department: string
  addedAtUtc: string | null
}

export interface TaskAssignee {
  id: string
  fullName: string
  department: string
}

export interface TaskDailyReport {
  id: string
  taskId: string
  userId: string
  userName: string
  reportDate: string
  completionPercent: number
  summary: string
  isApproved: boolean
  approvedById: string | null
  approvedByName: string
  approvedAtUtc: string | null
  createdAtUtc: string
}

export type TaskCommentPriority = 'Normal' | 'High' | 'Urgent'

export interface TaskComment {
  id: string
  taskId: string
  authorId: string
  authorName: string
  priority: TaskCommentPriority
  content: string
  createdAtUtc: string
}

export interface ProjectTask {
  id: string
  title: string
  description: string
  status: TaskStatus
  employeeId: string
  employeeName: string
  assignees: TaskAssignee[]
  startDate: string | null
  deliveryDate: string | null
  createdAtUtc: string
  completionPercent: number
  dailyReports: TaskDailyReport[]
  comments: TaskComment[]
}

export interface ProjectFile {
  id: string
  fileName: string
  contentType: string
  sizeBytes: number
  uploadedAtUtc: string
}

export interface Project {
  id: string
  name: string
  location: string
  description: string
  status: ProjectStatus
  department: string
  startDate: string | null
  deliveryDate: string | null
  employees: ProjectMember[]
  tasks: ProjectTask[]
  files?: ProjectFile[]
  createdById: string
  createdByName: string
  createdAtUtc: string
  isApproved?: boolean
  approvedById?: string | null
  approvedByName?: string
  approvedAtUtc?: string | null
}

export interface CreateProjectTaskItem {
  title: string
  description: string
  employeeIds: string[]
  startDate: string | null
  deliveryDate: string | null
}

export interface CreateProjectRequest {
  name: string
  location: string
  description: string
  status: ProjectStatus
  startDate: string | null
  deliveryDate: string | null
  createdByName?: string
  employeeIds: string[]
  tasks: CreateProjectTaskItem[]
}

export interface CreateTaskRequest {
  title: string
  description: string
  status: TaskStatus
  employeeId?: string | null
  employeeIds: string[]
  startDate: string | null
  deliveryDate: string | null
}

export interface AddProjectEmployeesRequest {
  employeeIds: string[]
}

export type MissionStatus = 'Scheduled' | 'InProgress' | 'Completed' | 'Cancelled'

export interface MissionFile {
  id: string
  fileName: string
  contentType: string
  sizeBytes: number
  uploadedAtUtc: string
}

export interface MissionTask {
  id: string
  title: string
  isCompleted: boolean
  addedByName: string
  createdAtUtc: string
  completedAtUtc: string | null
}

export interface MissionNote {
  id: string
  content: string
  authorName: string
  createdAtUtc: string
}

export interface Mission {
  id: string
  projectId: string | null
  projectName: string | null
  title: string
  employeeId: string
  employeeName: string
  employeeDepartment: string
  location: string
  scheduledAt: string
  clientName: string | null
  clientContact: string
  brief: string | null
  status: MissionStatus
  createdById: string | null
  createdByName: string | null
  createdAtUtc: string
  files: MissionFile[]
  tasks: MissionTask[]
  notes: MissionNote[]
}

export interface CreateMissionPayload {
  employeeId: string
  projectId?: string | null
  projectName?: string
  title?: string
  location: string
  scheduledAt: string
  clientName?: string
  clientContact: string
  brief?: string
  status?: MissionStatus
  files: File[]
}

export type NotificationType =
  | 'TaskAssigned'
  | 'TaskComment'
  | 'TaskCompleted'
  | 'ReportApproved'
  | 'DailyReportReminder'
  | 'MissionAssigned'
  | 'ProjectApprovalPending'

export interface EmployeeNotification {
  id: string
  type: NotificationType
  title: string
  message: string
  entityType: 'ProjectTask' | 'Mission' | 'Project'
  entityId: string
  relatedProjectId: string | null
  itemTitle: string
  contextName: string
  createdByName: string
  isRead: boolean
  readAtUtc: string | null
  createdAtUtc: string
}

export interface NotificationFeedResponse {
  items: EmployeeNotification[]
  unreadCount: number
}

export interface HealthStatus {
  status: string
  app: string
  framework: string
  timestampUtc: string
}
