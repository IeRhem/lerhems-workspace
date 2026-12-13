"use client"

import * as React from "react"
import Link from "next/link"
import { useQueryClient } from "@tanstack/react-query"
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type OnNodeDrag,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import type { components } from "@workspace/api-client"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Progress } from "@workspace/ui/components/progress"
import { Switch } from "@workspace/ui/components/switch"
import { cn } from "@workspace/ui/lib/utils"

import {
  ArrowUpRightIcon,
  CancelIcon,
  CheckIcon,
  EditIcon,
  PlusIcon,
} from "@/components/icons"
import { apiClient } from "@/lib/api"

type GoalTreeNode = components["schemas"]["GoalTreeNode"]

type GoalFlowData = {
  goal: GoalTreeNode
  isAuthenticated: boolean
  isStepping: boolean
  onToggleDone: (goal: GoalTreeNode) => void
  onNumericStep: (goal: GoalTreeNode, delta: number) => void
  onEditGoal: (goal: GoalTreeNode) => void
  onDeleteGoal: (goalId: string) => void
}

type GoalFlowNodeType = Node<GoalFlowData, "goalNode">

const HORIZON_DOT: Record<string, { dot: string; indicator: string; glow: string }> = {
  yearly: {
    dot: "bg-[#e2ff54]",
    indicator: "[&_[data-slot=progress-indicator]]:bg-[#e2ff54]",
    glow: "shadow-[0_0_24px_rgba(226,255,84,0.12)]",
  },
  monthly: {
    dot: "bg-sky-400",
    indicator: "[&_[data-slot=progress-indicator]]:bg-sky-400",
    glow: "shadow-[0_0_24px_rgba(56,189,248,0.12)]",
  },
  weekly: {
    dot: "bg-[#ff9c38]",
    indicator: "[&_[data-slot=progress-indicator]]:bg-[#ff9c38]",
    glow: "shadow-[0_0_24px_rgba(255,156,56,0.12)]",
  },
  daily: {
    dot: "bg-emerald-400",
    indicator: "[&_[data-slot=progress-indicator]]:bg-emerald-400",
    glow: "shadow-[0_0_24px_rgba(52,211,153,0.12)]",
  },
}

function GoalCardNode({ data }: NodeProps<GoalFlowNodeType>) {
  const { goal, isAuthenticated, isStepping, onToggleDone, onNumericStep, onEditGoal, onDeleteGoal } = data
  const style = HORIZON_DOT[goal.horizon] ?? {
    dot: "bg-[#e2ff54]",
    indicator: "[&_[data-slot=progress-indicator]]:bg-[#e2ff54]",
    glow: "shadow-[0_0_24px_rgba(226,255,84,0.12)]",
  }

  return (
    <div
      className={cn(
        "w-64 rounded-2xl border border-white/15 bg-[#151518] p-3.5 text-white",
        style.glow
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!size-2.5 !border-2 !border-[#151518] !bg-white/70"
      />

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className={cn("size-2 rounded-full", style.dot)} />
          <span className="font-mono tracking-wide text-neutral-300 uppercase">{goal.horizon}</span>
        </div>
        <span className="font-mono font-semibold text-neutral-300">{goal.progress_percent}%</span>
      </div>

      <p className="mt-2 text-xs leading-snug font-semibold text-white">{goal.title}</p>
      <p className="mt-1 font-mono text-[10px] text-neutral-400">
        {goal.period_start} → {goal.period_end}
      </p>

      <Progress
        value={goal.progress_percent}
        className={cn(
          "mt-2.5 [&_[data-slot=progress-track]]:h-1.5 [&_[data-slot=progress-track]]:bg-white/10",
          style.indicator
        )}
      />

      <div className="nodrag mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
        {goal.metric_type === "numeric" && goal.target_value !== null ? (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-neutral-300">
              {goal.current_value} / {goal.target_value}
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={!isAuthenticated || isStepping || goal.current_value <= 0}
                onClick={() => onNumericStep(goal, -1)}
                className="border-white/15 bg-white/5 text-white hover:bg-white/15"
              >
                -1
              </Button>
              <Button
                type="button"
                size="lg"
                variant="outline"
                disabled={!isAuthenticated || isStepping}
                onClick={() => onNumericStep(goal, 1)}
                className="border-white/15 bg-white/5 text-white hover:bg-white/15"
              >
                +1
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between gap-1.5">
            <span className="text-[11px] text-neutral-400 capitalize">
              {goal.status.replace("_", " ")}
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="lg"
                variant={goal.status === "done" ? "secondary" : "outline"}
                disabled={!isAuthenticated}
                onClick={() => onToggleDone(goal)}
                className={cn(
                  "rounded-full",
                  goal.status === "done"
                    ? "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
                    : "border-white/15 bg-white/10 text-white hover:bg-white/20"
                )}
              >
                {goal.status === "done" ? (
                  <>
                    <CheckIcon />
                    Done
                  </>
                ) : (
                  "Mark Done"
                )}
              </Button>
              {isAuthenticated && (
                <>
                  <Button
                    type="button"
                    size="icon-lg"
                    variant="ghost"
                    aria-label="Edit goal"
                    onClick={() => onEditGoal(goal)}
                    className="text-neutral-400 hover:bg-white/10 hover:text-white"
                  >
                    <EditIcon />
                  </Button>
                  <Button
                    type="button"
                    size="icon-lg"
                    variant="ghost"
                    aria-label="Delete goal"
                    onClick={() => onDeleteGoal(goal.id)}
                    className="text-neutral-400 hover:bg-white/10 hover:text-rose-400"
                  >
                    <CancelIcon />
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!size-2.5 !border-2 !border-[#151518] !bg-white/70"
      />
    </div>
  )
}

const nodeTypes = { goalNode: GoalCardNode }

function updateGoalCoordsInTree(
  nodes: GoalTreeNode[],
  goalId: string,
  canvasX: number,
  canvasY: number
): GoalTreeNode[] {
  return nodes.map((node) => {
    const updatedChildren =
      node.children.length > 0
        ? updateGoalCoordsInTree(node.children, goalId, canvasX, canvasY)
        : node.children
    if (node.id === goalId) {
      return {
        ...node,
        canvas_x: canvasX,
        canvas_y: canvasY,
        children: updatedChildren,
      }
    }
    if (updatedChildren !== node.children) {
      return { ...node, children: updatedChildren }
    }
    return node
  })
}

function buildGraphFromTree(
  roots: GoalTreeNode[],
  isAuthenticated: boolean,
  steppingGoalIds: ReadonlySet<string> | undefined,
  onToggleDone: (goal: GoalTreeNode) => void,
  onNumericStep: (goal: GoalTreeNode, delta: number) => void,
  onEditGoal: (goal: GoalTreeNode) => void,
  onDeleteGoal: (goalId: string) => void,
  ignoreSavedCoords = false
): { nodes: GoalFlowNodeType[]; edges: Edge[] } {
  const nodes: GoalFlowNodeType[] = []
  const edges: Edge[] = []
  let leafRow = 0

  function visit(node: GoalTreeNode, depth: number): number {
    let centerY: number
    if (node.children.length === 0) {
      centerY = leafRow * 185
      leafRow += 1
    } else {
      const childYs = node.children.map((child) => visit(child, depth + 1))
      centerY = (Math.min(...childYs) + Math.max(...childYs)) / 2
    }

    const x =
      !ignoreSavedCoords && node.canvas_x !== null && node.canvas_x !== undefined
        ? node.canvas_x
        : depth * 320 + 40
    const y =
      !ignoreSavedCoords && node.canvas_y !== null && node.canvas_y !== undefined
        ? node.canvas_y
        : centerY + 40

    nodes.push({
      id: node.id,
      type: "goalNode",
      position: { x, y },
      data: {
        goal: node,
        isAuthenticated,
        isStepping: Boolean(steppingGoalIds?.has(node.id)),
        onToggleDone,
        onNumericStep,
        onEditGoal,
        onDeleteGoal,
      },
    })

    for (const child of node.children) {
      edges.push({
        id: `${node.id}->${child.id}`,
        source: node.id,
        target: child.id,
        animated: child.status === "in_progress",
        style: { stroke: "rgba(255,255,255,0.28)", strokeWidth: 1.75 },
      })
    }

    return centerY
  }

  for (const root of roots) {
    visit(root, 0)
  }

  return { nodes, edges }
}

export function GoalsCanvas({
  treeNodes,
  isAuthenticated,
  steppingGoalIds,
  onToggleDone,
  onNumericStep,
  onEditGoal,
  onDeleteGoal,
  onFocusCreateForm,
  onRefresh,
}: {
  treeNodes: GoalTreeNode[]
  isAuthenticated: boolean
  steppingGoalIds?: ReadonlySet<string>
  onToggleDone: (goal: GoalTreeNode) => void
  onNumericStep: (goal: GoalTreeNode, delta: number) => void
  onEditGoal: (goal: GoalTreeNode) => void
  onDeleteGoal: (goalId: string) => void
  onFocusCreateForm: () => void
  onRefresh: () => Promise<void>
}) {
  const queryClient = useQueryClient()
  const [nodes, setNodes, onNodesChange] = useNodesState<GoalFlowNodeType>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])
  const [statusNote, setStatusNote] = React.useState<{
    tone: "ok" | "error"
    text: string
  } | null>(null)

  const latestHandlersRef = React.useRef({
    steppingGoalIds,
    onToggleDone,
    onNumericStep,
    onEditGoal,
    onDeleteGoal,
  })
  React.useEffect(() => {
    latestHandlersRef.current = {
      steppingGoalIds,
      onToggleDone,
      onNumericStep,
      onEditGoal,
      onDeleteGoal,
    }
  }, [steppingGoalIds, onToggleDone, onNumericStep, onEditGoal, onDeleteGoal])

  // Rebuild positions and edges only when tree data or auth status changes.
  React.useEffect(() => {
    const handlers = latestHandlersRef.current
    const built = buildGraphFromTree(
      treeNodes,
      isAuthenticated,
      handlers.steppingGoalIds,
      handlers.onToggleDone,
      handlers.onNumericStep,
      handlers.onEditGoal,
      handlers.onDeleteGoal,
      false
    )
    setNodes(built.nodes)
    setEdges(built.edges)
  }, [treeNodes, isAuthenticated, setNodes, setEdges])

  // Update node callbacks and stepping flags in place without resetting dragged positions.
  React.useEffect(() => {
    setNodes((currentNodes) =>
      currentNodes.map((n) => ({
        ...n,
        data: {
          ...n.data,
          isAuthenticated,
          isStepping: Boolean(steppingGoalIds?.has(n.id)),
          onToggleDone,
          onNumericStep,
          onEditGoal,
          onDeleteGoal,
        },
      }))
    )
  }, [isAuthenticated, steppingGoalIds, onToggleDone, onNumericStep, onEditGoal, onDeleteGoal, setNodes])

  const handleNodeDragStop: OnNodeDrag<GoalFlowNodeType> = async (_, node) => {
    if (!isAuthenticated) return
    const roundedX = Math.round(node.position.x)
    const roundedY = Math.round(node.position.y)
    const { error, response } = await apiClient.PATCH("/api/v1/goals/{goal_id}", {
      params: { path: { goal_id: node.id } },
      body: {
        canvas_x: roundedX,
        canvas_y: roundedY,
      },
    })
    if (error || !response.ok) {
      setStatusNote({ tone: "error", text: "Could not save position" })
      window.setTimeout(() => setStatusNote(null), 2000)
      return
    }
    queryClient.setQueryData<GoalTreeNode[]>(["goals-tree"], (old) =>
      old ? updateGoalCoordsInTree(old, node.id, roundedX, roundedY) : old
    )
    setStatusNote({ tone: "ok", text: "Saved canvas position" })
    window.setTimeout(() => setStatusNote(null), 1500)
  }

  async function handleAutoLayout() {
    const built = buildGraphFromTree(
      treeNodes,
      isAuthenticated,
      steppingGoalIds,
      onToggleDone,
      onNumericStep,
      onEditGoal,
      onDeleteGoal,
      true
    )
    setNodes(built.nodes)
    setEdges(built.edges)
    if (isAuthenticated) {
      await Promise.all(
        built.nodes.map((n) =>
          apiClient.PATCH("/api/v1/goals/{goal_id}", {
            params: { path: { goal_id: n.id } },
            body: {
              canvas_x: Math.round(n.position.x),
              canvas_y: Math.round(n.position.y),
            },
          })
        )
      )
      await onRefresh()
    }
  }

  const primaryRoot = treeNodes[0]

  async function handleToggleRootPublic(checked: boolean) {
    if (!isAuthenticated || !primaryRoot) return
    await apiClient.PATCH("/api/v1/goals/{goal_id}", {
      params: { path: { goal_id: primaryRoot.id } },
      body: { is_public: checked },
    })
    await onRefresh()
  }

  return (
    <div className="bg-dot-grid relative h-[600px] w-full overflow-hidden rounded-[26px] border border-white/10 bg-[#0d0d10]">
      {/* Top Floating Bar inspired by Image 2 */}
      <div className="pointer-events-none absolute top-4 right-4 left-4 z-10 flex flex-wrap items-center justify-between gap-2">
        <Badge
          variant="outline"
          className="pointer-events-auto h-7 gap-2 border-white/10 bg-[#151518]/90 px-3.5 text-xs text-neutral-300 backdrop-blur"
        >
          <span className="size-2 rounded-full bg-[#e2ff54]" />
          <span className="font-medium">Goal Dependency Graph</span>
          {statusNote && (
            <span className={statusNote.tone === "error" ? "text-rose-400" : "text-[#e2ff54]"}>
              · {statusNote.text}
            </span>
          )}
        </Badge>

        <div className="pointer-events-auto flex items-center gap-2">
          {primaryRoot?.is_public && primaryRoot.public_slug && (
            <Badge
              className="h-7 bg-white px-3.5 text-xs font-bold text-neutral-950 shadow-xs"
              render={<Link href={`/p/${primaryRoot.public_slug}`} />}
            >
              Share /p/{primaryRoot.public_slug}
              <ArrowUpRightIcon className="size-3.5" />
            </Badge>
          )}
          {isAuthenticated && primaryRoot && (
            <label className="flex cursor-pointer items-center gap-2 rounded-full border border-white/15 bg-[#151518]/90 px-3 py-1 text-xs text-white">
              <span>Public</span>
              <Switch checked={primaryRoot.is_public} onCheckedChange={handleToggleRootPublic} />
            </label>
          )}
        </div>
      </div>

      {treeNodes.length === 0 ? (
        <div className="flex h-full items-center justify-center p-6 text-center">
          <div className="max-w-sm space-y-2 rounded-2xl border border-white/10 bg-[#151518]/90 p-6 text-white">
            <p className="text-sm font-semibold">
              {isAuthenticated ? "No goals on your canvas yet" : "Sign in to build your goal graph"}
            </p>
            <p className="text-xs text-neutral-400">
              {isAuthenticated
                ? "Use the form above to add a Yearly goal, then break it down into Monthly, Weekly, and Daily nodes."
                : "Log in with GitHub to create and organize your Yearly → Daily goals."}
            </p>
          </div>
        </div>
      ) : (
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={handleNodeDragStop}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.25 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="#ffffff24" />
          <Controls className="!border-white/10 !bg-[#151518] !text-white" />
        </ReactFlow>
      )}

      {/* Bottom Floating Dock inspired by Image 2 */}
      <div className="pointer-events-none absolute right-0 bottom-4 left-0 z-10 flex justify-center px-4">
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-white/15 bg-[#151518]/95 px-3 py-2 text-xs text-white shadow-xl backdrop-blur">
          <Button
            type="button"
            size="lg"
            onClick={handleAutoLayout}
            className="rounded-xl bg-white px-3 font-semibold text-neutral-950 hover:bg-white/90"
          >
            Auto-Layout
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={onFocusCreateForm}
            className="rounded-xl border-white/15 bg-white/5 text-white hover:bg-white/15"
          >
            <PlusIcon />
            Add Goal Node
          </Button>
          <span className="hidden px-2 text-[11px] text-neutral-400 sm:inline">
            Drag nodes to organize · Scroll to zoom
          </span>
        </div>
      </div>
    </div>
  )
}
