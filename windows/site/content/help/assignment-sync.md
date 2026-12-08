---
title: Sync assignments between Planner and Project Professional
category: Sharing and Permissions
tags: assignment sync, reconcile, preview additions, per-person units, user account
related: planner-link, resources, permissions
applies-to: both
commands: assignmentSettings
---

## Enable or disable assignment sync

An administrator opens Project > Assignment sync, selects or clears the checkbox, then chooses Save setting. This setting applies to the site. With sync off, Planner and Project Professional assignments can be edited independently. Turning it off preserves existing assignments.

## Link a work resource and set units

1. Link the Planner card to its Project Professional task. See [Link a Planner card](planner-link.md). If a work resource already represents a person with an account, choose the User account and Resource under Link a work resource and choose Link resource. The link uses the account identity. Similar names alone do not establish a link.
2. With sync enabled, adding or removing a linked person in either view updates the other. Set Project default units and choose Save default to set the allocation for new assignments.
3. To change one person's allocation, select the task in Project Professional. Open Assignment sync, choose the person under Selected task assignments, enter the percentage and choose Save units. Adding a second person preserves the first person's units.

## Reconcile existing differences

1. Choose Preview additions for the current project. Review the tasks and people in the list. Reconciliation adds missing assignments. An empty preview reads "No additions."
2. For a preview you intend to apply, have the server administrator run tools\Backup-WorkplanStudio.ps1 -ForReconcile in the installation folder on the server. Wait for a verified backup for the previewed revision.
3. Choose Apply verified preview and confirm. If the revision changed, preview again and obtain a backup for that revision. Preview once more to check for remaining additions.
