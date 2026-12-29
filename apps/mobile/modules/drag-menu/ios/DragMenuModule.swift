// A task row's long press, done the way Reminders does it: UIKit's own context
// menu (the row lifts as its preview, the menu opens in Liquid Glass), and a
// drag interaction on the SAME view, so moving the finger after the lift turns
// the menu into a drag. `DropZoneView` round the list reports where the drag is
// and when it lands; the reorder itself is `dragReorder.tsx`'s own math.
//
// ⚠️ iPhone's UIDragInteraction is disabled by default — `draggable` turns it on.

import ExpoModulesCore
import UIKit

struct MenuItemRecord: Record {
  @Field var key: String = ""
  @Field var label: String = ""
  @Field var detail: String? = nil
  @Field var symbol: String? = nil
  @Field var on: Bool? = nil
  @Field var danger: Bool = false
  @Field var disabled: Bool = false
  /// A row that opens more rows: drawn as a native submenu. An older JS bundle
  /// never sends it, and an older build ignores it (the row then runs itself).
  @Field var items: [MenuItemRecord]? = nil
}

struct MenuGroupRecord: Record {
  @Field var key: String = ""
  @Field var title: String? = nil
  @Field var items: [MenuItemRecord] = []
}

public final class DragMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PijuDragMenu")

    View(DragMenuRowView.self) {
      Events("onAction", "onDragBegin", "onDragEnd")

      Prop("groups") { (view, groups: [MenuGroupRecord]) in
        view.groups = groups
      }

      Prop("draggable") { (view, on: Bool) in
        view.drag.isEnabled = on
      }
    }

    View(DropZoneView.self) {
      Events("onDragMove", "onDrop")
    }
  }
}

final class DragMenuRowView: ExpoView, UIContextMenuInteractionDelegate, UIDragInteractionDelegate {
  let onAction = EventDispatcher()
  let onDragBegin = EventDispatcher()
  let onDragEnd = EventDispatcher()
  var groups: [MenuGroupRecord] = []
  lazy var drag = UIDragInteraction(delegate: self)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIContextMenuInteraction(delegate: self))
    drag.isEnabled = false
    addInteraction(drag)
  }

  // MARK: The menu

  func contextMenuInteraction(
    _ interaction: UIContextMenuInteraction,
    configurationForMenuAtLocation location: CGPoint
  ) -> UIContextMenuConfiguration? {
    // No rows (a list in select mode) is no menu at all, as the JS path's.
    if groups.isEmpty { return nil }

    return UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
      UIMenu(children: (self?.groups ?? []).map { group in
        UIMenu(title: group.title ?? "", options: .displayInline, children: group.items.map { item in
          self?.element(item, key: "\(group.key)/\(item.key)") ?? UIMenu(children: [])
        })
      })
    }
  }

  /// One row; `key` is its path, `<group>/<item>[/<child>]`, which `onAction` reports.
  private func element(_ item: MenuItemRecord, key: String) -> UIMenuElement {
    let image = item.symbol.flatMap { UIImage(systemName: $0) }

    if let children = item.items, !children.isEmpty, !item.disabled {
      let menu = UIMenu(title: item.label, image: image, children: children.map { element($0, key: "\(key)/\($0.key)") })

      // The row's current value (Priority's, Assignee's), as a plain row shows it.
      menu.subtitle = item.detail

      return menu
    }

    let action = UIAction(title: item.label, image: image) { [weak self] _ in
      self?.onAction(["key": key])
    }

    action.subtitle = item.detail
    if let on = item.on { action.state = on ? .on : .off }
    if item.danger { action.attributes.insert(.destructive) }
    if item.disabled { action.attributes.insert(.disabled) }

    return action
  }

  // MARK: The drag

  func dragInteraction(_ interaction: UIDragInteraction, itemsForBeginning session: UIDragSession) -> [UIDragItem] {
    let item = UIDragItem(itemProvider: NSItemProvider())

    item.localObject = self

    return [item]
  }

  func dragInteraction(_ interaction: UIDragInteraction, sessionIsRestrictedToDraggingApplication session: UIDragSession) -> Bool {
    true
  }

  // The finger carries the preview; the row's own place becomes the gap (JS
  // hides it: UIKit restores this view's own alpha after the lift).
  func dragInteraction(_ interaction: UIDragInteraction, sessionWillBegin session: UIDragSession) {
    onDragBegin()
  }

  // After a drop too: `DropZoneView` has already reported it, so this is a no-op then.
  func dragInteraction(_ interaction: UIDragInteraction, session: UIDragSession, didEndWith operation: UIDropOperation) {
    onDragEnd()
  }
}

final class DropZoneView: ExpoView, UIDropInteractionDelegate {
  let onDragMove = EventDispatcher()
  let onDrop = EventDispatcher()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIDropInteraction(delegate: self))
  }

  func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
    session.localDragSession?.items.first?.localObject is DragMenuRowView
  }

  // `y` where the rows are measured (they are this view's children); `windowY`
  // as RN's `measureInWindow` and a pan's `moveY` are, for the edge scroll.
  func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
    onDragMove(["y": session.location(in: self).y, "windowY": session.location(in: window ?? self).y])

    return UIDropProposal(operation: .move)
  }

  func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
    onDrop()
  }
}
