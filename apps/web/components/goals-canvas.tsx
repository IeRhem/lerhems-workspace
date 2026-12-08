"use client"

import * as React from "react"
import Link from "next/link"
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
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { apiClient } from "@/lib/api"

type GoalTreeNode = components["schemas"]["GoalTreeNode"]

type GoalFlowData = {
  goal: GoalTreeNode
  isAuthenticated: boolean
  onToggleDone: (goal: GoalTreeNode) => void
  onNumericStep: (goal: GoalTreeNode, delta: number) => void
}

type GoalFlowNodeType = Node<GoalFlowData, "goalNode">

const HORIZON_DOT: Record<string, { dot: string; glow: string }> = {
  yearly: { dot: "bg-[#e2ff54]", glow: "shadow-[0_0_24px_rgba(226,255,84,0.12)]" },
  monthly: { dot: "bg-sky-400", glow: "shadow-[0_0_24px_rgba(56,189,248,0.12)]" },
  weekly: { dot: "bg-[#ff9c38]", glow: "shadow-[0_0_24px_rgba(255,156,56,0.12)]" },
  daily: { dot: "bg-emerald-400", glow: "shadow-[0_0_24px_rgba(52,211,153,0.12)]" },
}

function GoalCardNode({ data }: NodeProps<GoalFlowNodeType>) {
  const { goal, isAuthenticated, onToggleDone, onNumericStep } = data
  const style = HORIZON_DOT[goal.horizon] ?? {
    dot: "bg-[#e2ff54]",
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

      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
        <div
          className={cn("h-full rounded-full transition-all", style.dot)}
          style={{ width: `${Math.min(100, goal.progress_percent)}%` }}
        />
      </div>

      <div className="nodrag mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
        {goal.metric_type === "numeric" && goal.target_value !== null ? (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-neutral-300">
              {goal.current_value} / {goal.target_value}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!isAuthenticated || goal.current_value <= 0}
                onClick={() => onNumericStep(goal, -1)}
                className="rounded-lg border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] hover:bg-white/15 disabled:opacity-40"
              >
                -1
              </button>
              <button
                type="button"
                disabled={!isAuthenticated}
                onClick={() => onNumericStep(goal, 1)}
                className="rounded-lg border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] hover:bg-white/15 disabled:opacity-40"
              >
                +1
              </button>
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between">
            <span className="text-[11px] text-neutral-400 capitalize">
              {goal.status.replace("_", " ")}
            </span>
            <button
              type="button"
              disabled={!isAuthenticated}
              onClick={() => onToggleDone(goal)}
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors disabled:opacity-40",
                goal.status === "done"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-white/10 text-white hover:bg-white/20"
              )}
            >
              {goal.status === "done" ? "Done ✓" : "Mark Done"}
            </button>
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

function buildGraphFromTree(
  roots: GoalTreeNode[],
  isAuthenticated: boolean,
  onToggleDone: (goal: GoalTreeNode) => void,
  onNumericStep: (goal: GoalTreeNode, delta: number) => void,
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
      data: { goal: node, isAuthenticated, onToggleDone, onNumericStep },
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
  onToggleDone,
  onNumericStep,
  onFocusCreateForm,
  onRefresh,
}: {
  treeNodes: GoalTreeNode[]
  isAuthenticated: boolean
  onToggleDone: (goal: GoalTreeNode) => void
  onNumericStep: (goal: GoalTreeNode, delta: number) => void
  onFocusCreateForm: () => void
  onRefresh: () => Promise<void>
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<GoalFlowNodeType>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])
  const [statusNote, setStatusNote] = React.useState<string | null>(null)

  React.useEffect(() => {
    const built = buildGraphFromTree(
      treeNodes,
      isAuthenticated,
      onToggleDone,
      onNumericStep,
      false
    )
    setNodes(built.nodes)
    setEdges(built.edges)
  }, [treeNodes, isAuthenticated, onToggleDone, onNumericStep, setNodes, setEdges])

  const handleNodeDragStop: OnNodeDrag<GoalFlowNodeType> = async (_, node) => {
    if (!isAuthenticated) return
    await apiClient.PATCH("/api/v1/goals/{goal_id}", {
      params: { path: { goal_id: node.id } },
      body: {
        canvas_x: Math.round(node.position.x),
        canvas_y: Math.round(node.position.y),
      },
    })
    setStatusNote("Saved canvas position")
    window.setTimeout(() => setStatusNote(null), 1500)
  }

  async function handleAutoLayout() {
    const built = buildGraphFromTree(
      treeNodes,
      isAuthenticated,
      onToggleDone,
      onNumericStep,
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

  async function handleToggleRootPublic() {
    if (!isAuthenticated || !primaryRoot) return
    await apiClient.PATCH("/api/v1/goals/{goal_id}", {
      params: { path: { goal_id: primaryRoot.id } },
      body: { is_public: !primaryRoot.is_public },
    })
    await onRefresh()
  }

  return (
    <div className="bg-dot-grid relative h-[600px] w-full overflow-hidden rounded-[26px] border border-white/10 bg-[#0d0d10]">
      {/* Top Floating Bar inspired by Image 2 */}
      <div className="pointer-events-none absolute top-4 right-4 left-4 z-10 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-white/10 bg-[#151518]/90 px-3.5 py-1.5 text-xs text-neutral-300 backdrop-blur">
          <span className="size-2 rounded-full bg-[#e2ff54]" />
          <span className="font-medium">Goal Dependency Graph</span>
          {statusNote && <span className="text-[#e2ff54]">· {statusNote}</span>}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {primaryRoot?.is_public && primaryRoot.public_slug && (
            <Link
              href={`/p/${primaryRoot.public_slug}`}
              className="rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-neutral-950 shadow-xs transition-transform hover:scale-105"
            >
              Share /p/{primaryRoot.public_slug} ↗
            </Link>
          )}
          {isAuthenticated && primaryRoot && (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full border-white/15 bg-[#151518]/90 text-white hover:bg-white/10"
              onClick={handleToggleRootPublic}
            >
              {primaryRoot.is_public ? "Public: On" : "Make Public"}
            </Button>
          )}
        </div>
      </div>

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

      {/* Bottom Floating Dock inspired by Image 2 */}
      <div className="pointer-events-none absolute right-0 bottom-4 left-0 z-10 flex justify-center px-4">
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-white/15 bg-[#151518]/95 px-3 py-2 text-xs text-white shadow-xl backdrop-blur">
          <button
            type="button"
            onClick={handleAutoLayout}
            className="rounded-xl bg-white px-3 py-1.5 font-semibold text-neutral-950 transition-opacity hover:opacity-90"
          >
            Auto-Layout
          </button>
          <button
            type="button"
            onClick={onFocusCreateForm}
            className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 font-medium text-white hover:bg-white/15"
          >
            + Add Goal Node
          </button>
          <span className="hidden px-2 text-[11px] text-neutral-400 sm:inline">
            Drag nodes to organize · Scroll to zoom
          </span>
        </div>
      </div>
    </div>
  )
}
