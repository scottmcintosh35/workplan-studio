---
title: Link tasks with predecessors, lead or lag
category: Tasks and Scheduling
tags: dependency, predecessors, lead, lag, delay, links
related: gantt, critical, master, task-inspector
applies-to: project
commands: editLinks
---

A predecessor tells the scheduler which other task must start or finish first.

On either Gantt chart, click a **Predecessors** cell (or **Add link**). Enter task IDs separated by commas. For example, 1FS+2 waits two working days after task 1 finishes, and 1FS-1 allows one working day of overlap. For a different project, use project number#task link, such as 2#4FS+1. The combined chart shows project and task numbers. Press Enter to save and recalculate the schedule, or Escape to cancel. Clear the cell and press Enter to remove its links.

## Steps

1. Read the ID of the earlier task in the sheet.
2. Open the later task. In Links enter 1FS to start after task 1 finishes. A positive lag such as 1FS+2 adds two working days. A lead such as 1FS-1 allows overlap.
3. Save and check the bars and arrows in the Gantt chart. Use Task > Edit predecessors to review a link.

## Tip

FS means finish-to-start. SS links starts, FF links finishes, and SF links the predecessor start to the successor finish.
